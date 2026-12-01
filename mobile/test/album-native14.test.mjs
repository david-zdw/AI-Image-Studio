import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {homedir,tmpdir} from 'node:os';
import {delimiter,join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const src=fileURLToPath(new URL('../native-studio/src/main/java/studio/imagelab/bridge/',import.meta.url));
const sdk=[process.env.ANDROID_HOME,process.env.ANDROID_SDK_ROOT].filter(Boolean)
  .map(p=>join(p,'platforms','android-35','android.jar')).find(existsSync);
const json=[process.env.ALBUM_JSON_JAR,process.env.WAITING_JSON_JAR].filter(Boolean).find(existsSync);
const jacksonCache=join(process.env.GRADLE_USER_HOME||join(homedir(),'.gradle'),'caches/modules-2/files-2.1/com.fasterxml.jackson.core/jackson-core/2.18.3');
const jackson=[process.env.JACKSON_CORE_JAR,...(existsSync(jacksonCache)?readdirSync(jacksonCache).map(d=>join(jacksonCache,d,'jackson-core-2.18.3.jar')):[])].filter(Boolean).find(existsSync);
const jdk=spawnSync('javac',['-version'],{encoding:'utf8'}).status===0;
const context=`package android.content;
import java.io.File;
public abstract class Context {
  public abstract SharedPreferences getSharedPreferences(String name,int mode);
  public abstract File getFilesDir();
  public abstract File getCacheDir();
}`;
const fixture=`package studio.imagelab.bridge;
import java.io.*;
import java.lang.reflect.Proxy;
import java.nio.file.Files;
import java.util.*;
import android.content.*;
import org.json.*;

public class AlbumFixture {
  static final String A="0a000000-0000-0000-0000-000000000001", B="0a000000-0000-0000-0000-000000000002",
    C="0a000000-0000-0000-0000-000000000003", D="0a000000-0000-0000-0000-000000000004",
    E="0a000000-0000-0000-0000-000000000005", F="0a000000-0000-0000-0000-000000000006";
  static class Local extends Context {
    final Map<String,String> values=new HashMap<>(); final File root; boolean fail;
    Local(File root){this.root=root;}
    static <T> T mock(Class<T> type,java.lang.reflect.InvocationHandler handler){return type.cast(Proxy.newProxyInstance(type.getClassLoader(),new Class[]{type},handler));}
    final SharedPreferences prefs=mock(SharedPreferences.class,(obj,method,args)->{
      if(method.getName().equals("getString"))return values.getOrDefault((String)args[0],(String)args[1]);
      if(!method.getName().equals("edit"))throw new UnsupportedOperationException(method.getName());
      final Map<String,String> changes=new HashMap<>();
      return mock(SharedPreferences.Editor.class,(editor,m,a)->{
        switch(m.getName()){
          case "putString": changes.put((String)a[0],(String)a[1]);return editor;
          case "commit": changes.forEach((k,v)->{if(v==null)values.remove(k);else values.put(k,v);});
            boolean ok=!fail;fail=false;return ok; // Android can update in-memory state even without durable success.
          default: throw new UnsupportedOperationException(m.getName());
        }
      });
    });
    public SharedPreferences getSharedPreferences(String name,int mode){return prefs;}
    public File getFilesDir(){return root;}
    public File getCacheDir(){return root;}
  }
  static void check(boolean ok,String detail){if(!ok)throw new AssertionError(detail);}
  static File file(File dir,String name)throws Exception{File f=new File(dir,name);Files.write(f.toPath(),new byte[]{7});return f;}
  static JSONObject row(String id,String file)throws Exception{return new JSONObject().put("id",id).put("media",new JSONObject().put("file",file));}
  public static void main(String[] args)throws Exception{
    Local c=new Local(new File(args[0])); MediaFiles media=new MediaFiles(c);
    File owned=file(media.originals,A+".jpg"), thumb=file(media.thumbs,A+".jpg.jpg");
    File foreign=file(media.refs,B+".jpg"), foreignThumb=file(media.thumbs,B+".jpg.jpg"), external=file(c.root,"export.jpg");
    media.discardArtwork(A+".jpg");media.discardArtwork(B+".jpg");media.discardArtwork("../export.jpg");
    check(!owned.exists()&&!thumb.exists()&&foreign.isFile()&&foreignThumb.isFile()&&external.isFile(),"strict file partition");
    if(args.length==1)return;
    Journal j=new Journal(c,media);
    owned=file(media.originals,A+".jpg");
    File draft=file(media.originals,C+".jpg"), queued=file(media.originals,D+".jpg"), active=file(media.originals,F+".jpg");
    String art=new JSONArray().put(row(A,A+".jpg")).put(row(B,B+".jpg")).put(row(C,C+".jpg")).put(7)
      .put(row(D,D+".jpg")).put(row(E,D+".jpg")).put(row(F,F+".jpg")).toString();
    JSONObject snap=new JSONObject().put("refs",new JSONArray().put(new JSONObject().put("file",D+".jpg")));
    String queue=new JSONArray().put(new JSONObject().put("snapshot",snap)).toString();
    String jobs=new JSONArray().put(new JSONObject().put("id",B).put("inputFiles",new JSONArray().put(F+".jpg"))).toString();
    c.values.put("art",art);c.values.put(WaitingOrders.QUEUE_KEY,queue);c.values.put(JobLedger.KEY,jobs);
    c.values.put("draft",new JSONObject().put("refs",new JSONArray().put(new JSONObject().put("file",C+".jpg"))).toString());
    c.fail=true;
    try{j.removeWorks(new JSONArray().put(A).put(C));throw new AssertionError("failed commit accepted");}
    catch(IOException expected){check(c.values.get("art").equals(art)&&owned.exists()&&draft.exists(),"rollback and no file effects");}
    JSONArray removed=j.removeWorks(new JSONArray().put(C).put(A).put(C).put(D).put(F));
    check(removed.toString().equals(new JSONArray().put(C).put(A).put(D).put(F).toString()),"exact, deduped and input-order result");
    check(j.list().length()==3&&j.list().getInt(1)==7&&j.artwork(B)!=null&&j.artwork(E)!=null,"unselected and malformed siblings stay");
    check(!owned.exists()&&draft.exists()&&queued.exists()&&active.exists()&&foreign.exists()&&external.exists(),"reference or export retained");
    check(c.values.get(WaitingOrders.QUEUE_KEY).equals(queue)&&c.values.get(JobLedger.KEY).equals(jobs),"jobs untouched");
    check(j.removeWorks(new JSONArray().put(A)).length()==0,"retry is idempotent");
    c.values.put(JobLedger.KEY,"[null]");
    check(j.removeWorks(new JSONArray().put(E)).length()==1&&queued.exists(),"malformed task fails closed for files");
  }
}`;

test('原生相册：编译并验证只清理应用作品目录；有 Android-compatible JSON 时验证事务',
  {skip:!sdk||!jdk?'JDK 与 Android SDK 35 才能执行原生离线检查':false},t=>{
    const tmp=mkdtempSync(join(tmpdir(),'studio-album-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}));
    const ctx=join(tmp,'Context.java'),main=join(tmp,'AlbumFixture.java');
    writeFileSync(ctx,context);writeFileSync(main,fixture);
    assert.ok(jackson,'set JACKSON_CORE_JAR or cache the app’s locked jackson-core 2.18.3 dependency');
    const jar=[json,jackson,sdk].filter(Boolean).join(delimiter);
    const compile=spawnSync('javac',['-encoding','UTF-8','-cp',jar,'-d',tmp,ctx,main,
      ...['Journal','MediaFiles','WaitingOrders','JobLedger','RemoteReply','ImageReply','JobFailure','Gateway'].map(n=>join(src,`${n}.java`))],{encoding:'utf8'});
    assert.equal(compile.status,0,compile.stderr||String(compile.error));
    const run=spawnSync('java',['-cp',[tmp,jar].join(delimiter),'studio.imagelab.bridge.AlbumFixture',tmp,...(json?['json']:[])],{encoding:'utf8',timeout:10000});
    assert.equal(run.status,0,run.stderr||String(run.error));
    if(!json)t.diagnostic('未配置 ALBUM_JSON_JAR；已校验 Java 编译和真实目录隔离，事务夹具需 Android-compatible JSON JAR。');
  });
