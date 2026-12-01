import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join,delimiter} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {fileGenerationPlan} from '../src/core/filePlan.js';
import {cleanSettings,capabilities,buildInput} from '../src/ui/model.js';

const dir=fileURLToPath(new URL('../native-studio/src/main/java/studio/imagelab/bridge/',import.meta.url));
const jsonJar=process.env.WAITING_JSON_JAR || process.env.LIBRARY_JSON_JAR;
const jdk=spawnSync('javac',['-version']).status===0;
const png={file:'a1111111-1111-4111-8111-111111111111.png',mime:'image/png',bytes:44,uri:'file:///private/original.png',notes:['keep the coast']};
const jpg={file:'b1111111-1111-4111-8111-111111111111.jpg',mime:'image/jpeg',bytes:55,uri:'file:///private/original.jpg'};
const vendors=[['agnes',{}],['openai',{}],['grok',{}],['minimax',{}],['seedream',{}],['nanobanana',{}],['nanobanana',{schema:'openai',baseUrl:'https://images.example.net/v1'}],['openai-compatible',{schema:'openai',baseUrl:'https://images.example.net/work/v1'}],['openai-compatible',{schema:'minimax',baseUrl:'https://images.example.net/work/v1'}]];
function planData(id,patch,{withoutRefs=false}={}){
  const state=cleanSettings({providers:{[id]:patch}}),profile=state.providers[id],caps=capabilities(id,profile,state.modes[id]);
  const refs=withoutRefs?[]:[png,jpg].slice(0,Math.min(2,caps.maxRefs));
  const input=buildInput({prompt:refs.length?'雾青 @参考图 1':'雾青',profile,mode:caps.mode,refs});
  return {id,profile,mode:caps.mode,input,refs,parentId:'',credential:['fixture','must','not','persist'].join('-'),plan:fileGenerationPlan(id,profile,input,refs)};
}
const harness=`
package studio.imagelab.bridge;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;
public class WaitingFixture {
 static class Disk implements WaitingOrders.Store {
   final File file;
   boolean fail=false;
   Disk(File file){this.file=file;}
   public Object lock(){return this;}
   JSONObject data(){try{return file.exists()?new JSONObject(new String(Files.readAllBytes(file.toPath()),"UTF-8")):new JSONObject();}catch(Exception e){throw new RuntimeException(e);}}
   public String get(String key,String fallback){return data().optString(key,fallback);}
   public void write(String queue,String receipt)throws IOException{
     if(fail)throw new IOException("injected transaction failure");
     JSONObject storage=data();
     try{storage.put(WaitingOrders.QUEUE_KEY,queue);if(receipt!=null)storage.put(WaitingOrders.RECEIPT_KEY,receipt);}catch(JSONException e){throw new IOException(e);}
     Path tmp=Files.createTempFile(file.toPath().getParent(),"fixture",".part");
     Files.write(tmp,storage.toString().getBytes("UTF-8"));Files.move(tmp,file.toPath(),StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);
   }
 }
 static class Photos implements WaitingOrders.Reference {
   boolean missing=false;
   public long bytes(String file)throws Exception{if(missing)throw new IOException("fixture media gone");return file.endsWith(".png")?44:55;}
   public JSONObject describe(String file)throws Exception{return new JSONObject().put("file",file).put("bytes",bytes(file)).put("mime",file.endsWith(".png")?"image/png":"image/jpeg").put("uri","file:///hydrated/"+file);}
 }
 static void check(boolean ok){if(!ok)throw new AssertionError();}
 interface Work {void run()throws Exception;}
 static void failure(Work a)throws Exception {try{a.run();throw new AssertionError("expected failure");}catch(IOException|IllegalArgumentException|IllegalStateException|JSONException e){}}
 static JSONObject receipt(String id)throws JSONException{return new JSONObject().put("id",id).put("phase","generating");}
 static Object reverse(Object v)throws JSONException{
   if(v instanceof JSONObject){JSONObject src=(JSONObject)v,result=new JSONObject();ArrayList<String> keys=new ArrayList<>(src.keySet());Collections.reverse(keys);for(String k:keys)result.put(k,reverse(src.get(k)));return result;}
   if(v instanceof JSONArray){JSONArray a=(JSONArray)v,result=new JSONArray();for(int i=0;i<a.length();i++)result.put(reverse(a.get(i)));return result;}
   return v;
 }
 public static void main(String[] paths)throws Exception {
   File base=new File(paths[1]);Disk disk=new Disk(base);Photos photos=new Photos();WaitingOrders waiting=new WaitingOrders(disk,photos);
   JSONArray fixtures=new JSONArray(new String(Files.readAllBytes(Paths.get(paths[0])),"UTF-8")), hydrated=new JSONArray();
   for(int i=0;i<fixtures.length();i++){
     JSONObject source=fixtures.getJSONObject(i),plan=source.getJSONObject("plan"), added=waiting.enqueue(source.toString());String ticket=added.getString("ticket");
     String blob=disk.data().toString();check(!blob.contains(source.getString("credential"))&&!blob.contains("file:///")&&!blob.contains("credentialOrigin")&&!blob.contains("inlineData"));
     WaitingOrders restart=new WaitingOrders(new Disk(base),photos);
     JSONObject loaded=restart.load().getJSONObject(0);check(!loaded.has("planHash")&&ticket.equals(loaded.getString("ticket")));hydrated.put(loaded.getJSONObject("snapshot"));
     restart.prepare(ticket,(JSONObject)reverse(plan));
     JSONObject changed=new JSONObject(plan.toString());changed.getJSONObject("body").put("extra_unconfirmed_field",true);failure(()->restart.prepare(ticket,changed));
     check(restart.cancel(ticket));check(!restart.cancel(ticket));failure(()->restart.claim(ticket,receipt(ticket)));
   }
   JSONObject source=fixtures.getJSONObject(0), plan=source.getJSONObject("plan");
   String first=waiting.enqueue(source.toString()).getString("ticket");
   photos.missing=true;check(waiting.load().getJSONObject(0).getBoolean("invalid"));failure(()->waiting.prepare(first,plan));photos.missing=false;
   for(int i=1;i<WaitingOrders.LIMIT;i++)waiting.enqueue(source.toString());
   failure(()->waiting.enqueue(source.toString()));
   waiting.prepare(first,plan);disk.fail=true;failure(()->waiting.claim(first,receipt(first)));disk.fail=false;
   check(waiting.load().length()==WaitingOrders.LIMIT&&disk.get(WaitingOrders.RECEIPT_KEY,null)==null);
   waiting.claim(first,receipt(first));check(waiting.load().length()==WaitingOrders.LIMIT-1&&!waiting.cancel(first));
   check(disk.get(WaitingOrders.RECEIPT_KEY,null).equals(receipt(first).toString()));failure(()->waiting.claim(first,receipt(first)));
   final ExecutorService executor=Executors.newFixedThreadPool(2);
   try{
     for(int i=0;i<16;i++){
       Disk raceDisk=new Disk(new File(base.getParentFile(),"race-"+i));WaitingOrders race=new WaitingOrders(raceDisk,photos);
       String id=race.enqueue(source.toString()).getString("ticket");race.prepare(id,plan);
       CountDownLatch go=new CountDownLatch(1);
       Future<Boolean> canceled=executor.submit(()->{go.await();return race.cancel(id);});
       Future<Boolean> sent=executor.submit(()->{go.await();try{race.claim(id,receipt(id));return true;}catch(IllegalStateException gone){return false;}});
       go.countDown();check(canceled.get()!=sent.get());check(race.load().length()==0);check(sent.get()==(raceDisk.get(WaitingOrders.RECEIPT_KEY,null)!=null));
     }
   }finally{executor.shutdownNow();}
   Files.write(Paths.get(paths[2]),hydrated.toString().getBytes("UTF-8"));
 }
}`;

test('native waiting queue roundtrips every JS provider and atomically competes with cancellation', {skip:!jdk||!jsonJar||!existsSync(jsonJar)}, t=>{
  const fixtures=vendors.flatMap(([id,patch])=>[planData(id,patch),planData(id,patch,{withoutRefs:true})]);
  const tmp=mkdtempSync(join(tmpdir(),'studio-waiting-'));t.after(()=>rmSync(tmp,{recursive:true,force:true}));
  const input=join(tmp,'fixtures.json'),result=join(tmp,'hydrated.json'),main=join(tmp,'WaitingFixture.java');
  writeFileSync(input,JSON.stringify(fixtures));writeFileSync(main,harness);
  const compile=spawnSync('javac',['-encoding','UTF-8','-cp',jsonJar,'-d',tmp,join(dir,'Gateway.java'),join(dir,'WaitingOrders.java'),main],{encoding:'utf8'});
  assert.equal(compile.status,0,compile.stderr);
  const run=spawnSync('java',['-cp',[tmp,jsonJar].join(delimiter),'studio.imagelab.bridge.WaitingFixture',input,join(tmp,'queue.json'),result],{encoding:'utf8',timeout:20000});
  assert.equal(run.status,0,run.stderr||String(run.error));
  const items=JSON.parse(readFileSync(result,'utf8'));
  assert.equal(items.length,fixtures.length);
  for(const [i,s] of items.entries())assert.deepEqual(fileGenerationPlan(s.id,s.profile,s.input,s.refs),fixtures[i].plan,`${s.id}/${s.profile.schema||'default'}`);
});

test('queued confirmation moves the ticket durably before the process owner sends',()=>{
  const journal=readFileSync(join(dir,'Journal.java'),'utf8'),http=readFileSync(join(dir,'StudioHttp.java'),'utf8'),bridge=readFileSync(join(dir,'StudioModule.java'),'utf8'),jobs=readFileSync(join(dir,'StudioJobs.java'),'utf8');
  assert.match(journal,/updates\.put\(JobLedger\.KEY,[\s\S]*updates\.put\(WaitingOrders\.QUEUE_KEY,waiting\.removeForJobLocked\(ticket,plan\)\);\s*commit\(updates/);
  assert.match(http,/POST_BUDGET=15\*60_000L/);
  assert.match(http,/journal\.transition\(id,JobLedger\.QUEUED,sending\);[\s\S]*try\(TransferWakeLock hold=work\.keepTransferAwake\(POST_BUDGET\);Response r=jobCall\(req,POST_BUDGET,work\)\)/);
  assert.match(bridge,/void cancelWaiting\(String ticket,Promise p\)\{run\(store/);
  assert.match(bridge,/void generateQueued\(String raw,String meta,String ticket,Promise p\)\{run\(store/);
  assert.match(jobs,/PARALLEL=3/);
  assert.match(jobs,/journal\.admit\(row,plan,ticket\);\s*schedule\(id,plan,visible\)/);
});
