package studio.imagelab.bridge;
import android.content.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.*;
import java.util.*;

/** Atomic local waiting, recovery and artwork journal. */
final class Journal {
    private static final int ART_LIMIT=80;
    final SharedPreferences p;final MediaFiles files;final WaitingOrders waiting;
    Journal(Context c,MediaFiles f){
        p=c.getSharedPreferences("studio_journal_v1",0);files=f;
        waiting=new WaitingOrders(new WaitingOrders.Store(){
            public Object lock(){return p;}
            public String get(String name,String fallback){return p.getString(name,fallback);}
            public int extraWaitingLocked()throws JSONException{return JobLedger.queued(jobsLocked());}
            public void write(String queue,String receipt)throws IOException{
                String previous=p.getString(WaitingOrders.QUEUE_KEY,null);
                SharedPreferences.Editor editor=p.edit().putString(WaitingOrders.QUEUE_KEY,queue);
                if(receipt!=null)editor.putString(WaitingOrders.RECEIPT_KEY,receipt);
                if(!editor.commit()){
                    // A failed Android commit can still update the in-memory map. Restore it before releasing the lock.
                    SharedPreferences.Editor old=p.edit().putString(WaitingOrders.QUEUE_KEY,previous);
                    if(receipt!=null)old.remove(WaitingOrders.RECEIPT_KEY); // Claim began with no receipt.
                    old.commit();
                    throw new IOException("未能保存等候任务；没有发送请求，请检查存储空间");
                }
            }
        },new WaitingOrders.Reference(){
            public long bytes(String id){return files.get(id).length();}
            public JSONObject describe(String id)throws Exception{return files.describe(files.get(id));}
        });
    }
    JSONArray list()throws JSONException{return new JSONArray(p.getString("art","[]"));}
    JSONObject pending()throws JSONException{synchronized(p){String v=p.getString(WaitingOrders.RECEIPT_KEY,null);return v==null?null:new JSONObject(v);}}
    void begin(JSONObject receipt)throws Exception{synchronized(p){if(pending()!=null)throw new IllegalStateException("还有一笔未结束的请求，请先处理取回记录");pending(receipt);}}
    void pending(JSONObject receipt)throws Exception{synchronized(p){if(!p.edit().putString(WaitingOrders.RECEIPT_KEY,receipt.toString()).commit())throw new IOException("无法保存取回记录");}}
    void clear()throws IOException{synchronized(p){if(!p.edit().remove(WaitingOrders.RECEIPT_KEY).commit())throw new IOException("无法清除取回记录");}}
    private JSONArray jobsLocked()throws JSONException{return new JSONArray(p.getString(JobLedger.KEY,"[]"));}
    JSONArray jobs()throws JSONException{synchronized(p){return jobsLocked();}}
    JSONObject job(String id)throws JSONException{synchronized(p){return JobLedger.find(jobsLocked(),id);}}
    JSONObject artwork(String id)throws JSONException{synchronized(p){return JobLedger.find(list(),id);}}
    void verifyPlan(JSONObject row,JSONObject plan)throws Exception{
        String hash=row.optString("planHash");
        if(!hash.isEmpty()&&!hash.equals(WaitingOrders.fingerprint(plan)))throw new IllegalArgumentException("任务的原始请求与这次确认不一致");
    }
    void admit(JSONObject row,JSONObject plan,String ticket)throws Exception{synchronized(p){
        JSONArray jobs=jobsLocked();String id=row.getString("id");
        if(JobLedger.find(jobs,id)!=null||JobLedger.find(list(),id)!=null)throw new IllegalStateException("这笔任务已经接单");
        if(ticket==null&&waiting.countLocked()+JobLedger.queued(jobs)>=WaitingOrders.LIMIT)throw new IllegalStateException("最多保存 8 笔待发任务");
        if(jobs.length()>=256)throw new IllegalStateException("待核对记录已满，请先清理已结束的记录");
        Map<String,String> updates=new LinkedHashMap<>();
        Set<String> inputFiles=new HashSet<>();
        collectReferences(plan.optJSONArray("files"),inputFiles);
        collectFileMarkers(plan.opt("body"),inputFiles,0);
        // A queued worker may not open a multipart reference until after admission.
        // Remember only private file identifiers, never the plan or credentials.
        for(String name:inputFiles)files.get(name);
        row.put("inputFiles",new JSONArray(inputFiles));
        updates.put(JobLedger.KEY,JobLedger.replace(jobs,id,row).toString());
        if(ticket!=null)updates.put(WaitingOrders.QUEUE_KEY,waiting.removeForJobLocked(ticket,plan));
        commit(updates,"未能保存任务；没有发送请求，请检查存储空间");
    }}
    JSONObject transition(String id,String expected,JSONObject next)throws Exception{synchronized(p){
        JSONArray jobs=jobsLocked();JSONObject old=JobLedger.find(jobs,id);
        if(old==null||!expected.equals(old.optString("phase")))throw new IllegalStateException("任务已结束或状态已变化");
        commit(Collections.singletonMap(JobLedger.KEY,JobLedger.replace(jobs,id,next).toString()),"无法更新这笔任务的取回记录");
        return next;
    }}
    void recoverJobs()throws Exception{synchronized(p){
        JSONArray old=jobsLocked(), next=new JSONArray();JSONObject legacy=pending();
        for(int i=0;i<old.length();i++){
            JSONObject row=old.getJSONObject(i);String id=row.getString("id");
            files.clearJobParts(id,false);next.put(JobLedger.recover(row,files.hasJobMedia(id)));
        }
        if(legacy!=null){
            String id=legacy.optString("id");
            if(!JobLedger.validId(id))legacy.put("id",id=UUID.randomUUID().toString());
            if(JobLedger.find(next,id)==null&&JobLedger.find(list(),id)==null)next.put(JobLedger.recover(legacy,files.hasJobMedia(id)));
        }
        if(legacy!=null||!next.toString().equals(p.getString(JobLedger.KEY,"[]"))){
            Map<String,String> updates=new LinkedHashMap<>();updates.put(JobLedger.KEY,next.toString());
            if(legacy!=null)updates.put(WaitingOrders.RECEIPT_KEY,null);
            commit(updates,"无法迁移或恢复本机任务记录");
        }
    }}
    private void commit(Map<String,String> changes,String message)throws IOException{
        SharedPreferences.Editor edit=p.edit(), revert=p.edit();
        for(Map.Entry<String,String> e:changes.entrySet()){
            String k=e.getKey(), value=e.getValue();edit.putString(k,value);revert.putString(k,p.getString(k,null));
        }
        if(!edit.commit()){revert.commit();throw new IOException(message);}
    }
    static JSONObject jobView(JSONObject receipt,boolean active)throws JSONException{
        JSONObject view=new JSONObject();
        copyScalars(receipt,view,"id","phase","provider","startedAt","requestMs");
        JobFailure.view(receipt,view);
        String remote=receipt.optString("remoteId");
        if(RemoteReply.validId(remote))view.put("remoteId",remote); // No signed URL or credential crosses the bridge.
        view.put("meta",generationMeta(receipt.optJSONObject("meta"),receipt.optString("provider")));
        view.put("active",active).put("canRetrieve",!active&&JobLedger.retrievable(receipt))
                .put("autoBlocked",JobLedger.autoBlocked(receipt));
        return view;
    }
    JSONObject state()throws Exception{return state(Collections.emptySet(),Collections.emptySet());}
    JSONObject state(Set<String> active,Set<String> delayed)throws Exception{synchronized(p){
        JSONObject legacy=pending(), pendingView=legacy==null?null:jobView(legacy,false);
        JSONArray all=jobsLocked(), views=new JSONArray();
        for(int i=0;i<all.length();i++){
            JSONObject row=all.getJSONObject(i);String id=row.getString("id");boolean running=active.contains(id);
            if(!running)row=JobLedger.recover(row,files.hasJobMedia(id));
            JSONObject view=jobView(row,running);
            if(delayed.contains(id))view.put("retryScheduled",true);
            views.put(view);
            if(pendingView==null){pendingView=new JSONObject(view.toString());if(JobLedger.DOWNLOADING.equals(view.optString("phase")))pendingView.put("phase","download");}
        }
        return new JSONObject().put("history",list()).put("jobs",views).put("pending",pendingView==null?JSONObject.NULL:pendingView)
                .put("settings",new JSONObject(p.getString("settings","{}")));
    }}
    JSONObject finishJob(JSONObject media,JSONObject receipt,long download)throws Exception{synchronized(p){
        String id=receipt.getString("id");JSONArray jobs=jobsLocked(), old=list();
        JSONObject existing=JobLedger.find(old,id);if(existing!=null)return existing;
        JSONObject current=JobLedger.find(jobs,id);
        if(current==null||!JobLedger.LOCAL.equals(current.optString("phase")))throw new IllegalStateException("这笔任务不再等待落盘");
        JSONObject item=new JSONObject(current.getJSONObject("meta").toString());
        item.put("media",media).put("id",id).put("at",System.currentTimeMillis()).put("requestMs",current.optLong("requestMs")).put("downloadMs",download);
        JSONArray next=new JSONArray().put(item);ArrayList<String> drop=new ArrayList<>();
        for(int i=0;i<old.length();i++){
            JSONObject r=old.getJSONObject(i);if(next.length()<ART_LIMIT)next.put(r);else drop.add(r.getJSONObject("media").getString("file"));
        }
        Map<String,String> updates=new LinkedHashMap<>();updates.put("art",next.toString());
        updates.put(JobLedger.KEY,JobLedger.replace(jobs,id,null).toString());
        commit(updates,"本机历史未保存，可以重新认领原图");
        for(String name:drop)files.discard(name);
        return item;
    }}
    private static void copyScalars(JSONObject from,JSONObject to,String... names)throws JSONException{
        if(from!=null)for(String name:names){Object v=from.opt(name);if(v instanceof String||v instanceof Number||v instanceof Boolean)to.put(name,v);}
    }
    static JSONObject generationMeta(JSONObject source,String provider)throws JSONException{
        JSONObject safe=new JSONObject().put("provider",provider);
        copyScalars(source,safe,"model","prompt","size","ratio","quality","referenceCount","parentId");
        JSONObject options=new JSONObject();
        copyScalars(source==null?null:source.optJSONObject("options"),options,"model","size","ratio","quality","complexity","outputFormat","frameCount","frameDurationMs");
        return safe.put("options",options);
    }
    private static final int DRAFT_MAX=300*1024;
    private static JSONObject draftFields(JSONObject source)throws JSONException{
        JSONObject draft=new JSONObject();
        for(String key:new String[]{"prompt","parentId","focusId"}){
            Object value=source.opt(key);if(value instanceof String)draft.put(key,value);
        }
        // One local undo level for an explicit inspiration-to-editor replacement.
        Object undo=source.opt("undoPrompt");
        if(undo instanceof String && ((String)undo).length()<=12000)draft.put("undoPrompt",undo);
        JSONObject lens=source.optJSONObject("lens");
        if(lens!=null){JSONObject safeLens=new JSONObject();copyScalars(lens,safeLens,"enabled","camera","optic","focal","aperture");draft.put("lens",safeLens);}
        return draft;
    }
    private static boolean fileId(Object value){return value instanceof String&&((String)value).matches("[a-f0-9-]{36}\\.(jpg|png|webp|gif)");}
    private static JSONObject draftRef(JSONObject source)throws JSONException{
        if(source==null||!fileId(source.opt("file")))return null;
        JSONObject safe=new JSONObject().put("file",source.getString("file"));
        if(fileId(source.opt("originFile")))safe.put("originFile",source.getString("originFile"));
        if(source.opt("isMarked") instanceof Boolean)safe.put("isMarked",source.getBoolean("isMarked"));
        JSONArray notes=source.optJSONArray("notes");
        if(notes!=null){JSONArray list=new JSONArray();for(int i=0;i<notes.length();i++){Object note=notes.opt(i);if(note instanceof String)list.put(note);}safe.put("notes",list);}
        return safe;
    }
    synchronized void saveDraft(String value)throws Exception{
        if(value==null||value.length()>DRAFT_MAX||value.getBytes(StandardCharsets.UTF_8).length>DRAFT_MAX)throw new IllegalArgumentException("创作草稿过大");
        JSONObject source=new JSONObject(value), draft=draftFields(source);
        JSONArray in=source.optJSONArray("refs");
        if(in!=null){
            if(in.length()>16)throw new IllegalArgumentException("草稿最多保留 16 张参考图");
            JSONArray refs=new JSONArray();
            for(int i=0;i<in.length();i++){JSONObject ref=draftRef(in.optJSONObject(i));refs.put(ref==null?JSONObject.NULL:ref);}
            draft.put("refs",refs);
        }
        if(!p.edit().putString("draft",draft.toString()).commit())throw new IOException("创作草稿未保存");
    }
    synchronized JSONObject loadDraft()throws Exception{
        JSONObject source=new JSONObject(p.getString("draft","{}")), draft=draftFields(source);
        JSONArray in=source.optJSONArray("refs");
        if(in!=null){
            JSONArray refs=new JSONArray();
            for(int i=0;i<in.length();i++){
                JSONObject ref=draftRef(in.optJSONObject(i));
                if(ref==null){refs.put(JSONObject.NULL);continue;}
                try{
                    JSONObject described=files.describe(files.get(ref.getString("file")));
                    Iterator<String> keys=ref.keys();while(keys.hasNext()){String k=keys.next();described.put(k,ref.get(k));}
                    refs.put(described);
                }catch(IOException|IllegalStateException e){refs.put(JSONObject.NULL);}
            }
            draft.put("refs",refs);
        }
        return draft;
    }
    synchronized JSONObject finish(JSONObject media,JSONObject receipt,long download)throws Exception{JSONObject item=new JSONObject(receipt.getJSONObject("meta").toString());item.put("media",media).put("id",receipt.getString("id")).put("at",System.currentTimeMillis()).put("requestMs",receipt.optLong("requestMs")).put("downloadMs",download);
        JSONArray old=list(), next=new JSONArray().put(item);ArrayList<String> drop=new ArrayList<>();for(int i=0;i<old.length();i++){JSONObject r=old.getJSONObject(i);if(r.optString("id").equals(item.optString("id")))continue;if(next.length()<ART_LIMIT)next.put(r);else drop.add(r.getJSONObject("media").getString("file"));}
        synchronized(p){if(!p.edit().putString("art",next.toString()).remove(WaitingOrders.RECEIPT_KEY).commit())throw new IOException("本机历史未保存");}for(String name:drop)files.discard(name);return item;}
    private static void collectFile(Object value,Set<String> names){if(fileId(value))names.add((String)value);}
    private static void collectReferences(JSONArray refs,Set<String> names){
        if(refs==null)return;
        for(int i=0;i<refs.length();i++){
            JSONObject ref=refs.optJSONObject(i);
            if(ref!=null){collectFile(ref.opt("file"),names);collectFile(ref.opt("originFile"),names);}
        }
    }
    private static void collectFileMarkers(Object value,Set<String> names,int depth)throws JSONException{
        if(depth>20)throw new IllegalArgumentException("参考图参数层级无效");
        if(value instanceof JSONObject){
            JSONObject obj=(JSONObject)value;collectFile(obj.opt("$studioFile"),names);
            for(Iterator<String> i=obj.keys();i.hasNext();)collectFileMarkers(obj.opt(i.next()),names,depth+1);
        }else if(value instanceof JSONArray){
            JSONArray arr=(JSONArray)value;for(int i=0;i<arr.length();i++)collectFileMarkers(arr.opt(i),names,depth+1);
        }
    }
    private static void retainRefs(JSONArray refs,Set<String> names,boolean sparse)throws JSONException{
        for(int i=0;i<refs.length();i++){
            if(sparse&&refs.isNull(i))continue;
            JSONObject ref=refs.getJSONObject(i);
            if(!fileId(ref.opt("file"))||ref.has("originFile")&&!fileId(ref.opt("originFile")))throw new JSONException("本机引用记录不完整");
        }
        collectReferences(refs,names);
    }
    private static void retainTaskRefs(JSONObject row,Set<String> names,boolean waiting)throws JSONException{
        boolean snapshot=row.has("snapshot"),direct=row.has("inputFiles");
        if(waiting||snapshot)retainRefs(row.getJSONObject("snapshot").getJSONArray("refs"),names,false);
        if(direct){
            JSONArray refs=row.getJSONArray("inputFiles");
            for(int i=0;i<refs.length();i++){
                Object file=refs.opt(i);
                if(!fileId(file))throw new JSONException("本机任务引用记录不完整");
                collectFile(file,names);
            }
        }
        // A pre-existing job may have admitted inputs before file ownership was recorded.
        if(!waiting&&!snapshot&&!direct&&row.getJSONObject("meta").optInt("referenceCount",-1)!=0)
            throw new JSONException("旧任务的参考图不可确认");
    }
    private static void collectArtworkFile(JSONObject row,Set<String> names){
        JSONObject media=row==null?null:row.optJSONObject("media");
        if(media!=null)collectFile(media.opt("file"),names);
    }
    private Set<String> retainedArtworkFiles(Set<String> candidates)throws JSONException{
        Set<String> keep=new HashSet<>();
        JSONArray tasks=jobsLocked(), queue=new JSONArray(p.getString(WaitingOrders.QUEUE_KEY,"[]"));
        for(int i=0;i<tasks.length();i++){
            JSONObject task=tasks.getJSONObject(i);
            retainTaskRefs(task,keep,false);
            String id=task.getString("id");
            if(!JobLedger.validId(id))throw new JSONException("本机任务编号无效");
            for(String file:candidates)if(file.startsWith(id+"."))keep.add(file);
        }
        for(int i=0;i<queue.length();i++)retainTaskRefs(queue.getJSONObject(i),keep,true);
        JSONObject legacy=pending();
        if(legacy!=null){
            retainTaskRefs(legacy,keep,false);
            String id=legacy.getString("id");
            if(!JobLedger.validId(id))throw new JSONException("旧任务编号无效");
            for(String file:candidates)if(file.startsWith(id+"."))keep.add(file);
        }
        JSONObject draft=new JSONObject(p.getString("draft","{}"));
        if(draft.has("refs"))retainRefs(draft.getJSONArray("refs"),keep,true);
        return keep;
    }
    void remove(String id)throws Exception{removeWorks(new JSONArray().put(id));}
    JSONArray removeWorks(JSONArray ids)throws Exception{
        if(ids.length()<1||ids.length()>ART_LIMIT)throw new IllegalArgumentException("所选作品数量无效");
        Set<String> selected=new HashSet<>();
        for(int i=0;i<ids.length();i++){
            Object value=ids.opt(i);
            if(!(value instanceof String)||!JobLedger.validId((String)value))throw new IllegalArgumentException("所选作品编号无效");
            selected.add((String)value);
        }
        synchronized(p){
            JSONArray old=list(),next=new JSONArray(),removed=new JSONArray();
            Set<String> found=new LinkedHashSet<>(),candidates=new HashSet<>(),keep=new HashSet<>();
            for(int i=0;i<old.length();i++){
                JSONObject row=old.optJSONObject(i);String id=row==null?null:row.optString("id",null);
                if(selected.contains(id)){found.add(id);collectArtworkFile(row,candidates);}
                else{next.put(old.opt(i));collectArtworkFile(row,keep);}
            }
            if(found.isEmpty())return removed; // A refresh or second confirmation cannot delete any new row.
            // Damaged unrelated task/draft metadata must not risk retiring their source files.
            try{keep.addAll(retainedArtworkFiles(candidates));}catch(JSONException malformed){keep.addAll(candidates);}
            commit(Collections.singletonMap("art",next.toString()),"没有删除作品，请检查本机存储后重试");
            for(String file:candidates)if(!keep.contains(file))files.discardArtwork(file);
            for(int i=0;i<ids.length();i++)if(found.remove(ids.optString(i)))removed.put(ids.optString(i));
            return removed;
        }
    }
    synchronized void settings(String value)throws Exception{if(value==null||value.length()>280000)throw new IllegalArgumentException("设置过大");JSONObject s=new JSONObject(value);if(!p.edit().putString("settings",s.toString()).commit())throw new java.io.IOException("设置未保存");}
}
