import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {delimiter} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';

const jsonJar = process.env.LIBRARY_JSON_JAR;
const sdkJar = [process.env.ANDROID_HOME,process.env.ANDROID_SDK_ROOT].filter(Boolean).map(p=>join(p,'platforms','android-35','android.jar')).find(existsSync);
const jar = jsonJar || sdkJar;
const jdk = spawnSync('javac',['-version'],{encoding:'utf8'}).status === 0;
const storePath = fileURLToPath(new URL('../native-studio/src/main/java/studio/imagelab/bridge/PackStore.java', import.meta.url));
const harness = `
package studio.imagelab.bridge;
import java.io.*;
import java.nio.file.*;
import java.util.zip.*;
import java.nio.file.attribute.FileTime;
import java.nio.charset.StandardCharsets;
import org.json.*;

public class LibraryFixture {
  static byte[] bytes(String s){return s.getBytes(StandardCharsets.UTF_8);}
  static File zip(File dir,String name,String... fields)throws Exception{
    File file = new File(dir,name);
    try(ZipOutputStream out=new ZipOutputStream(new FileOutputStream(file))){
      for(int i=0;i<fields.length;i+=2){out.putNextEntry(new ZipEntry(fields[i]));out.write(bytes(fields[i+1]));out.closeEntry();}
    }
    return file;
  }
  static void check(boolean condition){if(!condition)throw new AssertionError();}
  interface Action {void run()throws Exception;}
  static void fails(Action action,String msg)throws Exception{
    try{action.run();throw new AssertionError("Expected: "+msg);}catch(IOException e){check(e.getMessage().contains(msg));}
  }
  static File cache(File dir,String name,String value,long version)throws Exception{
    File f=new File(dir,name);Files.write(f.toPath(),bytes(value));Files.setLastModifiedTime(f.toPath(),FileTime.fromMillis(version));return f;
  }
  public static void main(String[] args)throws Exception{
    File dir=new File(args[0]);
    File good = zip(dir,"good.zip","nested/manifest.json","{}","nested/img/example.webp","inert image sample","nested/note.txt","ignored");
    File dest=PackStore.mkdir(new File(dir,"dest"));
    File manifest=PackStore.extract(good,dest);
    check(PackStore.read(manifest,100).equals("{}"));
    check(new File(dest,"nested/img/example.webp").isFile());check(!new File(dest,"nested/note.txt").exists());
    fails(()->PackStore.extract(zip(dir,"duplicate.zip","manifest.json","{}","pack.json","{}"),PackStore.mkdir(new File(dir,"dupe"))),"多个资源清单");
    fails(()->PackStore.extract(zip(dir,"empty.zip","readme.txt","text"),PackStore.mkdir(new File(dir,"empty"))),"缺少");
    fails(()->PackStore.copy(new ByteArrayInputStream(bytes("1234")),new ByteArrayOutputStream(),3),"超过资源大小上限");
    File entry=cache(dir,"active","last good",10000),bad=cache(dir,"bad","unparsed",40000);
    PackStore.Replace replace=(a,b)->Files.move(a.toPath(),b.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
    check(!PackStore.settleCatalog(bad,entry,false,replace));check(!bad.exists());check(PackStore.read(entry,100).equals("last good"));
    File slow=cache(dir,"slow","older request",20000),fast=cache(dir,"fast","newer request",30000);
    check(PackStore.settleCatalog(fast,entry,true,replace));check(!PackStore.settleCatalog(slow,entry,true,replace));check(PackStore.read(entry,100).equals("newer request"));
    File io=cache(dir,"io","disk error",50000);
    fails(()->PackStore.settleCatalog(io,entry,true,(a,b)->{throw new IOException("disk error");}),"disk error");check(PackStore.read(entry,100).equals("newer request"));
    File legacy=PackStore.mkdir(new File(dir,"web-legacy")),persistent=PackStore.mkdir(new File(dir,"web-persistent"));
    cache(legacy,"two.txt","saved page two",20000);
    File restored=PackStore.restoreCacheEntry(persistent,legacy,"two.txt",128,3);
    check(restored.lastModified()==20000);check(!new File(legacy,"two.txt").exists());check(PackStore.read(restored,32).equals("saved page two"));
    cache(persistent,"first.txt","first",10000);cache(persistent,"detail.txt","saved detail",30000);
    PackStore.trimCache(persistent,128,2);
    check(!new File(persistent,"first.txt").exists()&&restored.exists()&&new File(persistent,"detail.txt").exists());
    PackStore.trimCache(persistent,12,2);check(!restored.exists()&&new File(persistent,"detail.txt").exists());
    cache(legacy,"exact.txt","old exact match",5000);
    File exact=PackStore.restoreCacheEntry(persistent,legacy,"exact.txt",64,1);
    check(exact.lastModified()==5000&&PackStore.read(exact,32).equals("old exact match"));
    check(!new File(persistent,"detail.txt").exists());
    check(!PackStore.restoreCacheEntry(persistent,legacy,"other-condition.txt",64,1).exists());
    if(args.length>1){
      PackStore store=new PackStore(new File(dir,"store"));
      String doc="{\\"id\\":\\"fixture\\",\\"items\\":[{\\"id\\":\\"one\\",\\"prompt\\":\\"offline\\",\\"ratio\\":\\"16:9\\"},{\\"id\\":\\"one\\",\\"prompt\\":\\"duplicate\\"},null]}";
      JSONObject installed=store.install("prompts",new ByteArrayInputStream(bytes(doc)),null);
      check(installed.getInt("count")==1&&installed.getInt("skipped")==2);
      check(new JSONArray(store.rows("prompts:fixture")).getJSONObject(0).getString("ratio").equals("16:9"));
      fails(()->store.install("prompts",new ByteArrayInputStream(bytes("{\\"id\\":\\"fixture\\",\\"items\\":[{}]}")),null),"有效条目");
      check(store.rows("prompts:fixture").contains("offline"));
      store.remove("prompts:fixture");check(store.list().length()==0);
    }
  }
}`;

test('native PackStore ZIP extraction and offline-cache refresh acceptance', {skip:!jar||!jdk?'JDK and Android SDK 35 (or LIBRARY_JSON_JAR) required':false}, () => {
  const temp=mkdtempSync(join(tmpdir(),'studio-library-fixture-'));
  try{
    const fixture=join(temp,'LibraryFixture.java');writeFileSync(fixture,harness,'utf8');
    const compile=spawnSync('javac',['-encoding','UTF-8','-cp',jar,'-d',temp,fixture,storePath],{encoding:'utf8'});
    assert.equal(compile.status,0,compile.stderr||String(compile.error));
    const run=spawnSync('java',['-cp',[temp,jar].join(delimiter),'studio.imagelab.bridge.LibraryFixture',temp,...(jsonJar?['json']:[])],{encoding:'utf8'});
    assert.equal(run.status,0,run.stderr||String(run.error));
  }finally{rmSync(temp,{recursive:true,force:true});}
});
