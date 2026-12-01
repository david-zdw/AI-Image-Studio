package studio.imagelab.bridge;

import android.content.Context;
import java.io.IOException;
import java.io.InterruptedIOException;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Iterator;
import java.util.Set;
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
        private final Context app;
        private final StudioJobs owner;
        volatile Call call;
        Work(String id){this(id,null,null);}
        Work(String id,Context app,StudioJobs owner){this.id=id;this.app=app;this.owner=owner;}
        TransferWakeLock keepTransferAwake(long millis){
            TransferWakeLock hold=TransferWakeLock.acquire(app,millis);
            if(owner!=null)owner.transferBegan(this);
            return hold;
        }
        PollWait keepTrustedPollAwake(long millis){return owner==null?PollWait.NONE:owner.beginPollWait(this,millis);}
    }
    static final class PollWait implements AutoCloseable {
        private static final PollWait NONE=new PollWait(null,null,0);
        private final StudioJobs owner;
        private final String id;
        private final long until;
        private TransferWakeLock hold;
        private boolean attempted;
        private PollWait(StudioJobs owner,String id,long until){this.owner=owner;this.id=id;this.until=until;}
        private void acquire(long now){
            if(attempted||until<=now)return;
            attempted=true;hold=TransferWakeLock.acquire(owner.app,until-now);
        }
        private void release(){if(hold!=null){hold.close();hold=null;}}
        @Override public void close(){if(owner!=null)owner.endPollWait(this);}
    }
    static final long POLL_CPU_WINDOW_MS=390_000L;
    private static final long POLL_HANDOFF_MS=2000L;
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
    private static final long MAX_PASSIVE_WAIT=15*60_000L;
    private final long retryWindowGap,foregroundWait,trustedPollWait,passiveWait;
    private final java.util.function.LongSupplier wallMillis;
    private static final class DelayedRead {
        final long at,protectedUntil;
        final boolean keepService;
        DelayedRead(long at,boolean keepService,long protectedUntil){this.at=at;this.keepService=keepService;this.protectedUntil=protectedUntil;}
        boolean holdsService(long elapsed){return keepService&&(protectedUntil==0||elapsed<protectedUntil);}
        boolean fenced(){return !keepService||protectedUntil>0;}
    }
    // One process timer for all receipts. By itself it neither starts a service nor wakes a sleeping device.
    private final java.util.concurrent.ScheduledThreadPoolExecutor timer=new java.util.concurrent.ScheduledThreadPoolExecutor(1);
    private final HashMap<String,DelayedRead> delayedReads=new HashMap<>();
    private final HashMap<String,PollWait> pollWaits=new HashMap<>();
    private final HashMap<String,Long> pollCpuDeadline=new HashMap<>();
    private final HashSet<String> repeatedInBackground=new HashSet<>();
    // First eligible wait fixes this durable deadline. Later valid in-flight hints can
    // use its remaining budget; a new response or foreground visit never moves it.
    private static final String RESERVED_POLL_UNTIL="reservedPollUntil";
    private final HashMap<String,Long> pollServiceDeadline=new HashMap<>();
    private java.util.concurrent.ScheduledFuture<?> wake;
    private final Runnable retryReady=()->{
        synchronized(this){
            if(timer.isShutdown())return;
            try{refillReads();}catch(Exception unavailable){/* The next foreground visit can try again. */}
        }
        StudioWorkService consumer=service;if(consumer!=null)consumer.workChanged();
    };
    // app may be null in the offline fixture, where no Android service is created.
    StudioJobs(Context app,MediaFiles media,KeyVault keys,Journal journal,StudioHttp net){
        this(app,media,keys,journal,net,30_000L);
    }
    StudioJobs(Context app,MediaFiles media,KeyVault keys,Journal journal,StudioHttp net,long retryWindowGap){
        this(app,media,keys,journal,net,retryWindowGap,ReadRetry.MAX_AUTOMATIC_WAIT,MAX_PASSIVE_WAIT);
    }
    StudioJobs(Context app,MediaFiles media,KeyVault keys,Journal journal,StudioHttp net,long retryWindowGap,
               long foregroundWait,long passiveWait){
        this(app,media,keys,journal,net,retryWindowGap,foregroundWait,ReadRetry.MAX_TRUSTED_POLL_WAIT,passiveWait,System::currentTimeMillis);
    }
    StudioJobs(Context app,MediaFiles media,KeyVault keys,Journal journal,StudioHttp net,long retryWindowGap,
               long foregroundWait,long trustedPollWait,long passiveWait,java.util.function.LongSupplier wallMillis){
        this.app=app;this.media=media;this.keys=keys;this.journal=journal;this.net=net;
        this.retryWindowGap=retryWindowGap;this.foregroundWait=foregroundWait;this.trustedPollWait=trustedPollWait;
        this.passiveWait=passiveWait;this.wallMillis=wallMillis;
        workers.allowCoreThreadTimeOut(true);timer.setRemoveOnCancelPolicy(true);
    }
    private void initialize()throws Exception{
        if(initialized)return;
        journal.recoverJobs();initialized=true;
    }
    synchronized void ready()throws Exception{initialize();}
    synchronized void foreground()throws Exception{
        initialize();recoveryEnabled=true;
        repeatedInBackground.removeIf(id->{DelayedRead read=delayedReads.get(id);return !active.containsKey(id)&&(read==null||!read.fenced());});
        collectReads();refillReads();
        if(needsForegroundService())promote();
    }
    synchronized void recoverInService(StudioWorkService consumer)throws Exception{
        if(service!=consumer)return;
        initialize();
        // Attaching a service in the existing process is not a new recovery window.
        if(!recoveryEnabled){recoveryEnabled=true;collectReads();}
        refillReads();
    }
    private static boolean automaticallyReadable(JSONObject row){
        return row!=null&&JobLedger.retrievable(row)&&!JobLedger.autoBlocked(row);
    }
    private void collectReads()throws Exception{
        JSONArray rows=journal.jobs();
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.getJSONObject(i);String id=row.getString("id");
            if(automaticallyReadable(row)&&!active.containsKey(id))startupReads.add(id);
        }
    }
    private static long retryAt(JSONObject row){
        return JobLedger.LOCAL.equals(row.optString("phase"))?0:row.optLong("retryNotBefore",0);
    }
    private synchronized PollWait beginPollWait(Work work,long delay){
        if(active.get(work.id)!=work||delay<=0||delay>ReadRetry.MAX_AUTOMATIC_WAIT)return PollWait.NONE;
        return beginPollWait(work.id,delay);
    }
    private synchronized void transferBegan(Work work){if(active.get(work.id)==work)clearPollWait(work.id);}
    private PollWait beginPollWait(String id,long delay){
        if(app==null)return PollWait.NONE;
        long now=android.os.SystemClock.elapsedRealtime();
        long cap=pollCpuDeadline.computeIfAbsent(id,ignored->{
            try{
                JSONObject row=journal.job(id);
                if(row==null||!JobLedger.REMOTE.equals(row.optString("phase"))||!JobLedger.hasStatusUrl(row))return now;
                long wallNow=wallMillis.getAsLong(),accepted=row.optLong("confirmedAt",row.optLong("startedAt",wallNow));
                return now+Math.max(0,POLL_CPU_WINDOW_MS-Math.max(0,wallNow-accepted));
            }catch(Exception unavailable){return now;}
        });
        long until=Math.min(cap,now+delay);
        if(until<=now)return PollWait.NONE;
        PollWait wait=new PollWait(this,id,until),previous=pollWaits.put(id,wait);
        if(previous!=null)previous.release();
        if(service!=null)wait.acquire(now);
        return wait;
    }
    private synchronized void endPollWait(PollWait wait){
        if(pollWaits.get(wait.id)==wait)pollWaits.remove(wait.id);
        wait.release();
    }
    private void clearPollWait(String id){
        PollWait wait=pollWaits.remove(id);if(wait!=null)wait.release();
    }
    private void clearDelayedRead(String id){
        DelayedRead read=delayedReads.remove(id);if(read!=null&&read.protectedUntil>0)clearPollWait(id);
    }
    private void forgetPollWindows(String id){
        clearPollWait(id);pollCpuDeadline.remove(id);pollServiceDeadline.remove(id);
    }
    private void refillReads()throws Exception{
        long now=wallMillis.getAsLong();
        try{
            Iterator<String> ids=startupReads.iterator();
            while(ids.hasNext()&&hasRoom()){
                String id=ids.next();JSONObject row=journal.job(id);ids.remove();
                if(!automaticallyReadable(row)||active.containsKey(id))continue;
                long notBefore=retryAt(row);
                DelayedRead pending=delayedReads.get(id);
                // An existing protected or passive delay retains its original classification and due time.
                if(pending!=null&&pending.fenced()&&pending.at>now&&pending.at>=notBefore)continue;
                if(notBefore>now){
                    if(pending==null||pending.at<notBefore)deferRead(row,notBefore,now);
                    continue;
                }
                delayedReads.remove(id);schedule(id,null,false);
            }
            Iterator<java.util.Map.Entry<String,DelayedRead>> delayed=delayedReads.entrySet().iterator();
            while(delayed.hasNext()&&hasRoom()){
                java.util.Map.Entry<String,DelayedRead> due=delayed.next();DelayedRead read=due.getValue();
                if(read.at>now){
                    if(read.protectedUntil>0&&!read.holdsService(android.os.SystemClock.elapsedRealtime()))clearPollWait(due.getKey());
                    continue;
                }
                String id=due.getKey();JSONObject row=journal.job(id);delayed.remove();
                if(automaticallyReadable(row)&&!active.containsKey(id)&&retryAt(row)<=now)schedule(id,null,false);
                else clearPollWait(id);
            }
        }finally{armWake(now);}
    }
    private boolean isTrustedPoll(JSONObject row,long due,long now){
        return retryAt(row)==due&&due>now&&due-now<=trustedPollWait
                &&row.optLong(ReadRetry.TRUSTED_POLL_NOT_BEFORE)==due
                &&JobLedger.REMOTE.equals(row.optString("phase"))&&JobLedger.hasStatusUrl(row);
    }
    private void deferRead(JSONObject row,long due,long now)throws Exception{
        long protectedUntil=isTrustedPoll(row,due,now)&&due-now<=passiveWait?reservePollWindow(row,due,now):0;
        deferRead(row,due,now,protectedUntil);
    }
    private void deferRead(JSONObject row,long due,long now,long protectedUntil)throws Exception{
        String id=row.getString("id");long delay=due-now;
        clearDelayedRead(id);
        if(delay>passiveWait)return;
        long notBefore=retryAt(row);
        boolean providerLong=notBefore>now&&(row.optLong(ReadRetry.LONG_RETRY_NOT_BEFORE)==notBefore
                ||row.optLong(ReadRetry.TRUSTED_POLL_NOT_BEFORE)==notBefore);
        if(protectedUntil>0)beginPollWait(id,protectedUntil-android.os.SystemClock.elapsedRealtime()+POLL_HANDOFF_MS);
        delayedReads.put(id,new DelayedRead(due,protectedUntil>0||!providerLong&&delay<=foregroundWait,protectedUntil));
    }
    private long reservePollWindow(JSONObject row,long due,long now)throws Exception{
        String id=row.getString("id");long reserved=row.optLong(RESERVED_POLL_UNTIL);
        if(reserved==0){
            reserved=now+trustedPollWait;
            row.put(RESERVED_POLL_UNTIL,reserved);journal.transition(id,JobLedger.REMOTE,row);
        }
        // Monotonic time prevents a backward wall-clock adjustment from extending this process's lease.
        long elapsed=android.os.SystemClock.elapsedRealtime(),deadline=pollServiceDeadline.getOrDefault(id,0L);
        if(deadline==0){
            deadline=elapsed+Math.max(0,Math.min(trustedPollWait,reserved-now));
            pollServiceDeadline.put(id,deadline);
        }
        return due<=reserved&&due-now<=deadline-elapsed?elapsed+due-now:0;
    }
    private void armWake(long now){
        if(wake!=null){wake.cancel(false);wake=null;}
        if(!hasRoom()||delayedReads.isEmpty())return;
        long elapsed=android.os.SystemClock.elapsedRealtime(),delay=Long.MAX_VALUE;
        for(DelayedRead read:delayedReads.values()){
            delay=Math.min(delay,read.at-now);
            // Moving the wall clock back cannot extend the foreground lease; the GET still honors wall time.
            if(read.protectedUntil>elapsed)delay=Math.min(delay,read.protectedUntil-elapsed);
        }
        wake=timer.schedule(retryReady,Math.max(1,delay),TimeUnit.MILLISECONDS);
    }
    synchronized JSONObject state(boolean visible)throws Exception{
        // Boot can race the first host resume. Normal JS refreshes must not open new retry windows.
        if(visible&&!recoveryEnabled)foreground();else initialize();
        Set<String> pendingReads=new HashSet<>(startupReads);pendingReads.addAll(delayedReads.keySet());
        return journal.state(new HashSet<>(active.keySet()),pendingReads);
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
        boolean local=media.hasJobMedia(id);
        if(!JobLedger.retrievable(row)&&!local)throw new IllegalStateException("没有安全可取回的结果，不会重新发送");
        if(!local&&retryAt(row)>wallMillis.getAsLong())throw new IllegalStateException("服务商要求稍后再试，原任务或原图已保留；不会重新生成。");
        requireRoom();startupReads.remove(id);clearDelayedRead(id);armWake(wallMillis.getAsLong());schedule(id,null,visible);
        return Journal.jobView(row,true);
    }
    synchronized boolean forget(String id)throws Exception{
        initialize();
        if(active.containsKey(id))throw new IllegalStateException("这笔任务仍在执行，不能清除");
        JSONObject row=journal.job(id);
        if(row==null)return false;
        journal.transition(id,row.getString("phase"),null);
        startupReads.remove(id);clearDelayedRead(id);forgetPollWindows(id);repeatedInBackground.remove(id);armWake(wallMillis.getAsLong());
        if(service!=null)service.workChanged();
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
        promotionAt=StudioWorkService.start(app)?now:-1;
    }
    private void schedule(String id,JSONObject plan,boolean visible){
        Work work=new Work(id,app,this);active.put(id,work);
        if(visible)promote();
        workers.execute(()->{
            try{
                if(plan==null)net.resumeJob(id,work);else net.sendJob(plan,journal.job(id),work);
            }catch(Exception e){recordFailure(id,e);}catch(OutOfMemoryError e){recordFailure(id,new IOException("手机可用内存不足，原图如已保存可再次取回。"));}
            finally{
                work.call=null;
                synchronized(StudioJobs.this){
                    if(active.get(id)==work)active.remove(id);
                    DelayedRead waiting=delayedReads.get(id);
                    if(waiting==null||waiting.protectedUntil==0)clearPollWait(id);
                    if(!delayedReads.containsKey(id)&&!startupReads.contains(id))try{
                        JSONObject row=journal.job(id);
                        if(row==null||JobLedger.FAILED.equals(row.optString("phase"))||JobLedger.UNKNOWN.equals(row.optString("phase"))){
                            repeatedInBackground.remove(id);forgetPollWindows(id);
                        }
                    }catch(Exception ignored){/* Nothing to reclaim yet. */}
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
            if((JobLedger.FAILED.equals(old)||JobLedger.UNKNOWN.equals(old))&&row.has("errorSource"))return;
            JobFailure evidence=failure instanceof JobFailure?(JobFailure)failure:null;
            if(evidence==null&&failure instanceof ReadRetry.Deferred&&failure.getCause() instanceof JobFailure)
                evidence=(JobFailure)failure.getCause();
            String phase=old;
            if(media.hasJobMedia(id))phase=JobLedger.LOCAL;
            else if(JobLedger.QUEUED.equals(old))phase=JobLedger.FAILED;
            else if(JobLedger.GENERATING.equals(old))phase=evidence!=null&&evidence.definite?JobLedger.FAILED:JobLedger.UNKNOWN;
            else if(JobLedger.REMOTE.equals(old)&&evidence!=null&&JobFailure.TASK.equals(evidence.source))phase=JobLedger.FAILED;
            String message=evidence==null?safeMessage(failure):evidence.reason;
            if(evidence==null){
                if(JobLedger.QUEUED.equals(old)||JobLedger.LOCAL.equals(phase))evidence=JobFailure.local(message);
                else if(JobLedger.GENERATING.equals(old)||JobLedger.REMOTE.equals(old)||failure instanceof ReadRetry.Deferred||failure instanceof InterruptedIOException)
                    evidence=JobFailure.noResponse(message);
            }
            boolean deferred=failure instanceof ReadRetry.Deferred||failure instanceof InterruptedIOException;
            row.put("phase",phase).put("autoBlocked",!deferred);
            if(evidence!=null)evidence.put(row,phaseMessage(failure instanceof ReadRetry.Deferred?failure.getMessage():message,phase,old));
            else {JobFailure.clear(row);row.put("error",phaseMessage(message,phase,old));}
            if(JobLedger.FAILED.equals(phase)){row.remove("statusUrl");row.remove("url");}
            if(!deferred||!JobLedger.retrievable(row)){
                row.remove("retryNotBefore");row.remove(ReadRetry.TRUSTED_POLL_NOT_BEFORE);row.remove(ReadRetry.LONG_RETRY_NOT_BEFORE);
            }else if(failure instanceof ReadRetry.Deferred){
                long until=((ReadRetry.Deferred)failure).retryNotBefore;
                if(until>retryAt(row)){
                    if(retryAt(row)==row.optLong(ReadRetry.LONG_RETRY_NOT_BEFORE)&&retryAt(row)>0)
                        row.put(ReadRetry.LONG_RETRY_NOT_BEFORE,until);
                    row.remove(ReadRetry.TRUSTED_POLL_NOT_BEFORE);row.put("retryNotBefore",until);
                }
            }
            journal.transition(id,old,row);
            if(failure instanceof ReadRetry.Deferred&&automaticallyReadable(row)){
                long now=wallMillis.getAsLong(),hint=retryAt(row);
                long due=isTrustedPoll(row,hint,now)?hint:Math.max(now+retryWindowGap,hint);
                synchronized(this){
                    long protectedUntil=isTrustedPoll(row,due,now)&&due-now<=passiveWait?reservePollWindow(row,due,now):0;
                    if(protectedUntil>0||due-now<=passiveWait&&repeatedInBackground.add(id))deferRead(row,due,now,protectedUntil);
                }
            }
        }catch(Exception ignored){
            // A commit failure must not discard a raw result. If the disk is unwritable,
            // state() reconciles the durable file/phase and a later claim can retry it.
        }
    }
    static String phaseMessage(String reason,String phase,String old){
        if(JobLedger.UNKNOWN.equals(phase))return reason+" 无法确认是否接单或计费，不会自动重发。";
        if(JobLedger.QUEUED.equals(old))return reason+" 这笔未发出。";
        return reason;
    }
    private static String safeMessage(Exception e){
        if(e instanceof InterruptedIOException)return "等待超时或连接中断。";
        String m=e.getMessage();
        if(m!=null&&m.length()<=170&&!m.contains("://")&&!m.contains("/data/")&&!m.contains("[Source:")
                &&m.matches("(?s).*[\\u3400-\\u9fff].*")&&!(e instanceof org.json.JSONException)&&!(e instanceof com.fasterxml.jackson.core.JsonProcessingException)){
            String safe=JobFailure.clean(m,JobFailure.Secrets.NONE,170);
            if(!safe.isEmpty())return safe;
        }
        return "网络、服务商响应或本机文件不可用。";
    }
    synchronized boolean hasWork(){return !active.isEmpty();}
    synchronized boolean needsForegroundService(){
        if(confirming>0||hasWork())return true;
        long elapsed=android.os.SystemClock.elapsedRealtime();
        for(DelayedRead read:delayedReads.values())if(read.holdsService(elapsed))return true;
        return false;
    }
    synchronized void attach(StudioWorkService next){
        service=next;promotionAt=-1;
        long elapsed=android.os.SystemClock.elapsedRealtime();
        for(PollWait wait:pollWaits.values())wait.acquire(elapsed);
    }
    private void releaseServiceWaits(){for(PollWait wait:pollWaits.values())wait.release();}
    synchronized void detach(StudioWorkService old){if(service==old){service=null;releaseServiceWaits();}}
    synchronized void stopIfIdle(StudioWorkService consumer){if(service==consumer&&!needsForegroundService()&&consumer.stopIdle())detach(consumer);}
    synchronized void closeFixture(){workers.shutdownNow();timer.shutdownNow();releaseServiceWaits();}
}
