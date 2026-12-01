package studio.imagelab.bridge;

import android.content.Context;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Iterator;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import org.json.JSONArray;
import org.json.JSONObject;

/** Process owner: no Activity, ReactContext, Promise or view participates in delivery. */
final class StudioJobs {
    static final int PARALLEL=3;
    private static StudioJobs instance;
    static synchronized StudioJobs get(Context context){
        if(instance==null){
            Context app=context.getApplicationContext();MediaFiles media=new MediaFiles(app);
            KeyVault keys=new KeyVault(app);Journal journal=new Journal(app,media);
            instance=new StudioJobs(app,media,keys,journal,new StudioHttp(media,keys,journal));
        }
        return instance;
    }
    static final class Work {
        final String id;
        volatile Call call;
        Work(String id){this.id=id;}
    }
    private final Context app;
    final MediaFiles media;
    final KeyVault keys;
    final Journal journal;
    final StudioHttp net;
    private final ThreadPoolExecutor workers=new ThreadPoolExecutor(PARALLEL,PARALLEL,35,TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(WaitingOrders.LIMIT));
    private final HashMap<String,Work> active=new HashMap<>();
    private final LinkedHashSet<String> startupReads=new LinkedHashSet<>();
    private boolean initialized, recoveryEnabled;
    private volatile StudioWorkService service;
    private long promotionAt=-1;
    // app may be null in the offline fixture, where no Android service is created.
    StudioJobs(Context app,MediaFiles media,KeyVault keys,Journal journal,StudioHttp net){
        this.app=app;this.media=media;this.keys=keys;this.journal=journal;this.net=net;
        workers.allowCoreThreadTimeOut(true);
    }
    private void initialize()throws Exception{
        if(initialized)return;
        journal.recoverJobs();
        JSONArray rows=journal.jobs();
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i);
            if(JobLedger.retrievable(row)&&!JobLedger.autoBlocked(row))
                startupReads.add(row.getString("id"));
        }
        initialized=true;
    }
    synchronized void ready()throws Exception{initialize();}
    synchronized void foreground()throws Exception{
        initialize();recoveryEnabled=true;
        refillReads();
        if(!active.isEmpty())promote();
    }
    synchronized void recoverInService(StudioWorkService consumer)throws Exception{
        if(service!=consumer)return;
        initialize();recoveryEnabled=true;refillReads();
    }
    private void refillReads()throws Exception{
        if(!recoveryEnabled)return;
        Iterator<String> ids=startupReads.iterator();
        while(ids.hasNext()&&hasRoom()){
            String id=ids.next();JSONObject row=journal.job(id);ids.remove();
            if(row!=null&&!active.containsKey(id)&&JobLedger.retrievable(row))schedule(id,null,false);
        }
    }
    synchronized JSONObject state(boolean visible)throws Exception{
        if(visible)foreground();else initialize();
        return journal.state(new HashSet<>(active.keySet()));
    }
    private boolean hasRoom(){return active.size()<PARALLEL+WaitingOrders.LIMIT&&workers.getQueue().remainingCapacity()>0;}
    private void requireRoom(){if(!hasRoom())throw new IllegalStateException("最多 3 笔同时执行、8 笔待发，请稍后再试");}
    // Hold the optional foreground service across even a slow local file/queue check.
    // A transient Android policy denial never invalidates a user's actual foreground tap.
    private int confirming;
    synchronized void beginConfirmation(boolean visible){++confirming;if(visible)promote();}
    synchronized void endConfirmation(){--confirming;if(service!=null)service.workChanged();}
    JSONObject submitConfirmed(String raw,boolean visibleAtTap)throws Exception{
        ready();
        JSONObject source=WaitingOrders.readSource(raw),plan=source.getJSONObject("plan");
        JSONObject waitingRow=journal.waiting.enqueueSnapshot(source);
        String ticket=waitingRow.getString("ticket");
        // A crash between the two durable writes leaves a provably unsent, manual-only ticket.
        // After admit, recovery never replays a paid POST. No React callback owns either step.
        JSONObject receipt=submit(plan,new JSONObject(),ticket,visibleAtTap);
        return new JSONObject().put("ticket",ticket).put("receipt",receipt);
    }
    synchronized JSONObject submit(JSONObject plan,JSONObject meta,String ticket,boolean visible)throws Exception{
        initialize();
        if(ticket!=null){
            JSONObject existing=journal.job(ticket);
            if(existing!=null){journal.verifyPlan(existing,plan);return Journal.jobView(existing,active.containsKey(ticket));}
            JSONObject completed=journal.artwork(ticket);
            if(completed!=null)return new JSONObject().put("id",ticket).put("phase","ready");
        }
        requireRoom();
        String id=ticket==null?UUID.randomUUID().toString():ticket;
        String provider=Gateway.provider(plan.getString("provider"));
        JSONObject snapshot=ticket==null?null:journal.waiting.prepareJob(ticket,plan);
        if(snapshot!=null)meta=WaitingOrders.receiptMeta(snapshot,plan);
        JSONObject row=new JSONObject().put("id",id).put("phase",JobLedger.QUEUED).put("provider",provider)
                .put("origin",plan.getString("credentialOrigin")).put("auth",plan.getString("auth"))
                .put("planHash",WaitingOrders.fingerprint(plan)).put("startedAt",System.currentTimeMillis())
                .put("meta",Journal.generationMeta(meta,provider));
        if(snapshot!=null)row.put("snapshot",snapshot);
        net.prepareJobRequest(plan,row); // Fail local key, plan and reference checks before acceptance.
        journal.admit(row,plan,ticket);
        schedule(id,plan,visible);
        return Journal.jobView(row,true);
    }
    synchronized JSONObject retrieve(String id,boolean visible)throws Exception{
        initialize();
        JSONObject row=journal.job(id);
        if(row==null){if(journal.artwork(id)!=null)return new JSONObject().put("id",id).put("phase","ready");throw new IllegalStateException("找不到这笔待取回的任务");}
        if(active.containsKey(id))return Journal.jobView(row,true);
        if(!JobLedger.retrievable(row)&&!media.hasJobMedia(id))throw new IllegalStateException("没有安全可取回的结果，不会重新发送");
        requireRoom();startupReads.remove(id);schedule(id,null,visible);
        return Journal.jobView(row,true);
    }
    synchronized boolean forget(String id)throws Exception{
        initialize();
        if(active.containsKey(id))throw new IllegalStateException("这笔任务仍在执行，不能清除");
        JSONObject row=journal.job(id);
        if(row==null)return false;
        journal.transition(id,row.getString("phase"),null);
        media.clearJobParts(id,true);
        return true;
    }
    synchronized JSONObject retrieveFirst(boolean visible)throws Exception{
        initialize();JSONArray rows=journal.jobs();
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i);
            if(JobLedger.retrievable(row)||media.hasJobMedia(row.getString("id")))return retrieve(row.getString("id"),visible);
        }
        throw new IllegalStateException("没有可安全取回的任务");
    }
    synchronized boolean forgetFirst()throws Exception{
        initialize();JSONArray rows=journal.jobs();
        for(int i=0;i<rows.length();i++){
            String id=rows.getJSONObject(i).getString("id");if(!active.containsKey(id))return forget(id);
        }
        return false;
    }
    private void promote(){
        if(service!=null||app==null)return;
        long now=android.os.SystemClock.elapsedRealtime();
        if(promotionAt>=0&&now-promotionAt<5000)return;
        promotionAt=now;StudioWorkService.start(app);
    }
    private void schedule(String id,JSONObject plan,boolean visible){
        Work work=new Work(id);active.put(id,work);
        if(visible)promote();
        workers.execute(()->{
            try{
                if(plan==null)net.resumeJob(id,work);else net.sendJob(plan,journal.job(id),work);
            }catch(Exception e){recordFailure(id,e);}catch(OutOfMemoryError e){recordFailure(id,new IOException("手机可用内存不足，原图如已保存可再次取回。"));}
            finally{
                work.call=null;
                synchronized(StudioJobs.this){
                    if(active.get(id)==work)active.remove(id);
                    try{refillReads();}catch(Exception unavailable){/* A later foreground read can resume. */}
                }
                StudioWorkService consumer=service;if(consumer!=null)consumer.workChanged();
            }
        });
    }
    private void recordFailure(String id,Exception failure){
        try{
            JSONObject row=journal.job(id);if(row==null)return;
            String old=row.getString("phase");
            if(JobLedger.FAILED.equals(old)&&row.has("error"))return;
            String phase=old;
            if(media.hasJobMedia(id))phase=JobLedger.LOCAL;
            else if(JobLedger.QUEUED.equals(old))phase=JobLedger.FAILED;
            else if(JobLedger.GENERATING.equals(old))phase=JobLedger.UNKNOWN;
            String message=safeMessage(failure);
            if(JobLedger.UNKNOWN.equals(phase))message+=" 无法确认是否接单或计费，不会自动重发。";
            else if(JobLedger.QUEUED.equals(old))message+=" 这笔未发出。";
            boolean deferred=failure instanceof ReadRetry.Deferred||failure instanceof InterruptedIOException;
            journal.transition(id,old,row.put("phase",phase).put("error",message).put("autoBlocked",!deferred));
        }catch(Exception ignored){
            // A commit failure must not discard a raw result. If the disk is unwritable,
            // state() reconciles the durable file/phase and a later claim can retry it.
        }
    }
    private static String safeMessage(Exception e){
        if(e instanceof InterruptedIOException)return "等待超时或连接中断。";
        String m=e.getMessage();
        if(m!=null&&m.length()<=170&&!m.contains("://")&&!m.contains("/data/")&&!m.contains("[Source:")
                &&m.matches("(?s).*[\\u3400-\\u9fff].*")&&!(e instanceof org.json.JSONException)&&!(e instanceof com.fasterxml.jackson.core.JsonProcessingException))return m;
        return "网络、服务商响应或本机文件不可用。";
    }
    synchronized boolean hasWork(){return !active.isEmpty();}
    synchronized void attach(StudioWorkService next){service=next;promotionAt=-1;}
    synchronized void detach(StudioWorkService old){if(service==old)service=null;}
    synchronized void stopIfIdle(StudioWorkService consumer){if(confirming==0&&active.isEmpty()&&service==consumer&&consumer.stopIdle())service=null;}
    void closeFixture(){workers.shutdownNow();}
}
