package studio.imagelab.bridge;

import android.content.Context;
import android.os.PowerManager;
import java.time.Duration;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.Proxy;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Collections;
import java.util.HashSet;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.LongSupplier;
import java.util.zip.CRC32;
import java.util.zip.DeflaterOutputStream;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import okhttp3.mockwebserver.SocketPolicy;
import okhttp3.tls.HandshakeCertificates;
import okhttp3.tls.HeldCertificate;
import okio.Buffer;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.LooperMode;
import org.robolectric.shadows.ShadowPowerManager;
import org.robolectric.shadows.ShadowSystemClock;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(manifest=Config.NONE,sdk=28)
public class StudioJobsTest {
    private static final String HOST="jobs.studio.test", KEY="public-offline-fixture-key";
    private static final byte[] IMAGE=Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kS1cAAAAASUVORK5CYII=");
    private Context context;
    private MediaFiles media;
    private Journal journal;
    private StudioJobs jobs;
    private MockWebServer gateway;
    private HandshakeCertificates clientTLS;
    private InetAddress loopback;
    private String origin;

    @Before public void setup()throws Exception{
        context=RuntimeEnvironment.getApplication();media=new MediaFiles(context);journal=new Journal(context,media);
        assertTrue(journal.p.edit().clear().commit());
        loopback=InetAddress.getByAddress(new byte[]{127,0,0,1});
        HeldCertificate cert=new HeldCertificate.Builder().commonName("Offline Studio fixture").addSubjectAlternativeName(HOST).build();
        HandshakeCertificates serverTLS=new HandshakeCertificates.Builder().heldCertificate(cert).build();
        clientTLS=new HandshakeCertificates.Builder().addTrustedCertificate(cert.certificate()).build();
        gateway=new MockWebServer();gateway.useHttps(serverTLS.sslSocketFactory(),false);gateway.start(loopback,0);
        origin=new HttpUrl.Builder().scheme("https").host(HOST).port(gateway.getPort()).build().toString().replaceFirst("/$","");
        jobs=owner(journal);
    }
    @After public void shutdown()throws Exception{if(jobs!=null)jobs.closeFixture();if(gateway!=null)gateway.shutdown();}
    private StudioJobs owner(Journal store){return owner(store,Thread::sleep);}
    private StudioJobs owner(Journal store,ReadRetry.Pause pause){return owner(store,pause,30_000L);}
    private StudioJobs owner(Journal store,ReadRetry.Pause pause,long retryWindowGap){
        return owner(store,pause,retryWindowGap,120_000L,15*60_000L);
    }
    private StudioJobs owner(Journal store,ReadRetry.Pause pause,long retryWindowGap,long foregroundWait,long passiveWait){
        return owner(null,store,pause,retryWindowGap,foregroundWait,ReadRetry.MAX_TRUSTED_POLL_WAIT,passiveWait,System::currentTimeMillis);
    }
    private StudioJobs owner(Context app,Journal store,ReadRetry.Pause pause,long retryWindowGap,long foregroundWait,
                             long trustedPollWait,long passiveWait,LongSupplier wall){
        OkHttpClient.Builder ok=new OkHttpClient.Builder().proxy(Proxy.NO_PROXY).dns(host->Collections.singletonList(loopback))
                .sslSocketFactory(clientTLS.sslSocketFactory(),clientTLS.trustManager());
        return new StudioJobs(app,media,null,store,new StudioHttp(media,scope->KEY,store,ok,pause),retryWindowGap,foregroundWait, trustedPollWait,passiveWait,wall);
    }
    private JSONObject plan(String endpoint,String prompt)throws Exception{
        return new JSONObject().put("url",origin+endpoint).put("provider","agnes").put("auth","bearer")
                .put("credentialOrigin",origin).put("encoding","json").put("body",new JSONObject().put("prompt",prompt));
    }
    private static JSONObject meta(String prompt)throws Exception{return new JSONObject().put("prompt",prompt).put("provider","agnes");}
    private JSONObject accepted(String prompt)throws Exception{
        return jobs.submit(plan("/v1/images/generations",prompt),meta(prompt),null,true);
    }
    private RecordedRequest take()throws Exception{
        RecordedRequest request=gateway.takeRequest(5,TimeUnit.SECONDS);assertNotNull(request);return request;
    }
    private static MockResponse raw(byte[] bytes){return new MockResponse().setHeader("Content-Type","image/png").setBody(new Buffer().write(bytes));}
    private static MockResponse json(int status,String body){return new MockResponse().setResponseCode(status).setHeader("Content-Type","application/json").setBody(body);}
    interface Condition {boolean ok()throws Exception;}
    private static void eventually(Condition check)throws Exception{
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(20);
        while(System.nanoTime()<until){if(check.ok())return;Thread.sleep(20);}
        assertTrue("native work did not reach expected durable state",check.ok());
    }
    private JSONObject view(String id)throws Exception{return JobLedger.find(jobs.state(false).getJSONArray("jobs"),id);}
    private static final int LONG_WIDTH=256, LONG_HEIGHT=8000;
    private static void pngChunk(DataOutputStream out,String type,byte[] data)throws IOException{
        byte[] tag=type.getBytes(StandardCharsets.US_ASCII);
        CRC32 crc=new CRC32();crc.update(tag);crc.update(data);
        out.writeInt(data.length);out.write(tag);out.write(data);out.writeInt((int)crc.getValue());
    }
    private static byte[] longImage()throws IOException{
        ByteArrayOutputStream header=new ByteArrayOutputStream(13);
        try(DataOutputStream ihdr=new DataOutputStream(header)){
            ihdr.writeInt(LONG_WIDTH);ihdr.writeInt(LONG_HEIGHT);
            ihdr.write(new byte[]{8,2,0,0,0}); // RGB8, deflate, standard filtering, no interlace.
        }
        ByteArrayOutputStream pixels=new ByteArrayOutputStream(LONG_WIDTH*LONG_HEIGHT*3);
        try(DeflaterOutputStream zlib=new DeflaterOutputStream(pixels)){
            Random random=new Random(81);byte[] row=new byte[1+LONG_WIDTH*3];
            for(int y=0;y<LONG_HEIGHT;y++){
                random.nextBytes(row);row[0]=0; // PNG filter type None for each scanline.
                zlib.write(row);
            }
        }
        ByteArrayOutputStream image=new ByteArrayOutputStream(pixels.size()+64);
        try(DataOutputStream png=new DataOutputStream(image)){
            png.writeLong(0x89504e470d0a1a0aL);
            pngChunk(png,"IHDR",header.toByteArray());
            pngChunk(png,"IDAT",pixels.toByteArray());
            pngChunk(png,"IEND",new byte[0]);
        }
        assertTrue(image.size()>5*1024*1024);return image.toByteArray();
    }
    @Test public void threeRequestsStartBeforeAnyFinishesAndEightMayWait()throws Exception{
        CountDownLatch release=new CountDownLatch(1);
        gateway.setDispatcher(new Dispatcher(){@Override public MockResponse dispatch(RecordedRequest req)throws InterruptedException{
            release.await(20,TimeUnit.SECONDS);return json(422,"{}");
        }});
        try{
            HashSet<String> all=new HashSet<>();
            for(int i=0;i<3;i++)all.add(accepted("separately approved "+i).getString("id"));
            for(int i=0;i<3;i++)assertEquals("POST",take().getMethod());
            for(int i=3;i<11;i++)all.add(accepted("separately approved "+i).getString("id"));
            assertEquals(11,all.size());
            assertNull(gateway.takeRequest(200,TimeUnit.MILLISECONDS));
            assertEquals(8,JobLedger.queued(journal.jobs()));
            assertThrows(IllegalStateException.class,()->accepted("twelfth"));
            assertThrows(IllegalStateException.class,()->jobs.forget(all.iterator().next()));
            // While work runs without a bridge listener or visible Activity, it is never unknown.
            JSONArray current=jobs.state(false).getJSONArray("jobs");
            for(int i=0;i<current.length();i++)assertTrue(current.getJSONObject(i).getBoolean("active"));
        }finally{release.countDown();}
        eventually(()->!jobs.hasWork());assertEquals(11,gateway.getRequestCount());
        assertEquals(11,journal.jobs().length());
    }
    @Test public void synchronousHttpsLongImageContinuesWithoutForegroundOrCallback()throws Exception{
        byte[] png=longImage();
        String response="{\"data\":[{\"b64_json\":\""+Base64.getEncoder().encodeToString(png)+"\"}]}";
        gateway.enqueue(json(200,response).throttleBody(1024*1024,100,TimeUnit.MILLISECONDS));
        JSONObject ack=accepted("synthesized long image");String id=ack.getString("id");
        assertEquals("POST",take().getMethod());
        assertEquals(JobLedger.GENERATING,view(id).getString("phase"));
        assertTrue(view(id).getBoolean("active"));
        // The caller disappears now; no Promise, LifecycleEventListener or target Activity owns the Work.
        eventually(()->journal.artwork(id)!=null&&!jobs.hasWork());
        Journal reopened=new Journal(context,new MediaFiles(context));
        JSONObject item=reopened.artwork(id), desc=item.getJSONObject("media");
        assertEquals(id+".png",desc.getString("file"));assertEquals(png.length,desc.getLong("bytes"));
        assertEquals(LONG_WIDTH,desc.getInt("width"));assertEquals(LONG_HEIGHT,desc.getInt("height"));
        assertEquals(1,reopened.list().length());assertEquals(1,gateway.getRequestCount());
        assertFalse(reopened.state().toString().contains(KEY));
    }
    @Test public void persistedRemoteAndLocalRecoverButUnknownAndPreSendNeverPost()throws Exception{
        jobs.ready();
        JSONObject a=receipt(JobLedger.GENERATING), b=receipt(JobLedger.QUEUED), c=receipt(JobLedger.GENERATING), d=receipt(JobLedger.REMOTE);
        String unknown=a.getString("id"),unsent=b.getString("id"),local=c.getString("id"),remote=d.getString("id");
        c.put("autoBlocked",true); // A permanent read error must not suppress a later durable local file.
        d.put("remoteId","server-job-001").put("statusUrl",origin+"/status/001");
        // Reopen the exact pre-0.14 disk shape: these already-admitted rows deliberately have
        // no request plan or inputFiles. Do not run them through the current admission path.
        assertTrue(journal.p.edit().putString(JobLedger.KEY,new JSONArray().put(a).put(b).put(c).put(d).toString()).commit());
        try(FileOutputStream out=new FileOutputStream(media.jobStage(local,".part"))){out.write(IMAGE);}
        media.commitJobStage(local); // The process can die before this phase enters preferences.
        CountDownLatch release=new CountDownLatch(1);
        gateway.setDispatcher(new Dispatcher(){@Override public MockResponse dispatch(RecordedRequest req)throws InterruptedException{
            release.await(15,TimeUnit.SECONDS);
            return json(200,"{\"job_id\":\"server-job-001\",\"data\":[{\"b64_json\":\""+Base64.getEncoder().encodeToString(IMAGE)+"\"}]}");
        }});
        jobs.closeFixture();jobs=owner(new Journal(context,media));
        try{
            JSONObject before=view(remote);assertFalse(before.getBoolean("active"));assertTrue(before.getBoolean("canRetrieve"));
            jobs.state(true);
            RecordedRequest lookup=take();assertEquals("GET",lookup.getMethod());assertEquals("/status/001",lookup.getPath());
            JSONObject inFlight=view(remote);assertTrue(inFlight.getBoolean("active"));assertFalse(inFlight.getBoolean("canRetrieve"));
            assertTrue(jobs.retrieve(remote,true).getBoolean("active"));
            assertNull(gateway.takeRequest(200,TimeUnit.MILLISECONDS));
        }finally{release.countDown();}
        eventually(()->!jobs.hasWork());assertEquals(1,gateway.getRequestCount());
        assertEquals(JobLedger.UNKNOWN,view(unknown).getString("phase"));
        assertFalse(view(unknown).getBoolean("canRetrieve"));
        assertEquals(JobLedger.FAILED,view(unsent).getString("phase"));
        assertThrows(IllegalStateException.class,()->jobs.retrieve(unknown,true));
        assertNotNull(journal.artwork(local));assertNotNull(journal.artwork(remote));
        assertTrue(jobs.forget(unknown));assertNotNull(journal.artwork(remote));
    }
    @Test public void acceptedRemoteIdIsDurableAndWrongLateResponseCannotClaimIt()throws Exception{
        gateway.enqueue(json(202,"{\"job_id\":\"server-correct\",\"status_url\":\"/check/correct\"}"));
        gateway.enqueue(json(200,"{\"data\":[{\"b64_json\":\""+Base64.getEncoder().encodeToString(IMAGE)+"\"}],\"job_id\":\"server-other\"}"));
        String id=accepted("async receipt").getString("id");
        assertEquals("POST",take().getMethod());assertEquals("GET",take().getMethod());
        eventually(()->!jobs.hasWork());
        assertNull(journal.artwork(id));assertEquals("server-correct",journal.job(id).getString("remoteId"));
        assertTrue(view(id).getBoolean("canRetrieve"));assertTrue(view(id).getBoolean("autoBlocked"));
        jobs.closeFixture();jobs=owner(new Journal(context,media));jobs.foreground();
        assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));
        gateway.enqueue(raw(IMAGE));assertTrue(jobs.retrieve(id,true).getBoolean("active"));
        assertEquals("GET",take().getMethod());eventually(()->!jobs.hasWork());assertNotNull(journal.artwork(id));
        assertEquals(3,gateway.getRequestCount());
    }
    @Test public void disconnectedSynchronousPostDoesNotBlockAnotherConfirmation()throws Exception{
        gateway.enqueue(new MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST));
        String one=accepted("ambiguous send").getString("id");assertEquals("POST",take().getMethod());
        eventually(()->!jobs.hasWork());assertEquals(JobLedger.UNKNOWN,view(one).getString("phase"));
        assertEquals(JobFailure.NO_RESPONSE,view(one).getString("errorSource"));
        assertEquals("",view(one).getString("errorCode"));assertFalse(view(one).getString("errorReason").isEmpty());
        assertFalse(view(one).getBoolean("canRetrieve"));
        jobs.closeFixture();jobs=owner(new Journal(context,media));jobs.foreground();jobs.foreground();
        assertThrows(IllegalStateException.class,()->jobs.retrieve(one,true));
        assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));assertEquals(1,gateway.getRequestCount());
        gateway.enqueue(raw(IMAGE));String two=accepted("next independent approval").getString("id");
        assertEquals("POST",take().getMethod());eventually(()->!jobs.hasWork());
        assertNotNull(journal.artwork(two));assertEquals(2,gateway.getRequestCount());
    }
    @Test public void backgroundGetRetriesStatusDisconnectAndImageBodyWithoutReposting()throws Exception{
        CopyOnWriteArrayList<Long> waits=new CopyOnWriteArrayList<>();
        CountDownLatch backoff=new CountDownLatch(1), resume=new CountDownLatch(1);
        jobs.closeFixture();jobs=owner(journal,millis->{
            waits.add(millis);
            if(waits.size()==1){backoff.countDown();resume.await(10,TimeUnit.SECONDS);}
        });
        String imageUrl=origin+"/image.png?sign=fixture";
        gateway.enqueue(json(202,"{\"data\":{\"task_id\":\"server-read-retry\"}}").addHeader("Location","/status/safe"));
        gateway.enqueue(json(503,"{}").addHeader("Retry-After","2"));
        gateway.enqueue(new MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST));
        gateway.enqueue(json(200,"{\"data\":{\"task_id\":\"server-read-retry\",\"state\":\"processing\"}}").addHeader("Retry-After","6"));
        gateway.enqueue(json(200,"{\"job_id\":\"server-read-retry\",\"data\":[{\"url\":\""+imageUrl+"\"}]}"));
        gateway.enqueue(json(429,"{}").addHeader("Retry-After","3"));
        gateway.enqueue(raw(IMAGE).setSocketPolicy(SocketPolicy.DISCONNECT_DURING_RESPONSE_BODY));
        gateway.enqueue(raw(IMAGE));
        String id=accepted("recover in background").getString("id");
        try{
            assertEquals("POST",take().getMethod());
            assertEquals("/status/safe",take().getPath());
            assertTrue(backoff.await(5,TimeUnit.SECONDS));
            JSONObject active=view(id); // Background read: no Activity/bridge owns the request.
            assertTrue(active.getBoolean("active"));assertFalse(active.getBoolean("canRetrieve"));
            assertEquals(JobLedger.REMOTE,active.getString("phase"));
            assertEquals("server-read-retry",new Journal(context,media).job(id).getString("remoteId"));
            assertFalse(active.toString().contains(imageUrl));
            assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));
        }finally{resume.countDown();}
        for(int i=0;i<6;i++){
            RecordedRequest request=take();assertEquals("GET",request.getMethod());
            assertEquals(i<3?"/status/safe":"/image.png?sign=fixture",request.getPath());
        }
        eventually(()->!jobs.hasWork());
        assertNotNull(journal.artwork(id));assertEquals(8,gateway.getRequestCount());
        assertEquals(5,waits.size());assertEquals(2000L,waits.get(0).longValue());
        assertTrue(waits.get(1)>=2000L&&waits.get(1)<=2400L);
        assertEquals(6000L,waits.get(2).longValue());assertEquals(3000L,waits.get(3).longValue());
    }
    @Test public void sevenChannelsMapSelectedErrorsWithoutReposting()throws Exception{
        // Offline fixtures exercise the wire envelopes used by these presets, not live provider responses.
        String[][] cases={
                {"agnes","bearer","{\"code\":310,\"message\":\"model unavailable\"}","310","model unavailable"},
                {"openai","bearer","{\"error\":{\"code\":\"invalid_request\",\"message\":\"Unsupported size\"}}","invalid_request","Unsupported size"},
                {"grok","bearer","{\"error\":\"Image generation disabled\"}","","Image generation disabled"},
                {"minimax","bearer","{\"base_resp\":{\"status_code\":1008,\"status_msg\":\"insufficient balance\"}}","1008","insufficient balance"},
                {"seedream","bearer","{\"error\":{\"code\":\"InvalidParameter\",\"message\":\"Resolution is invalid\"}}","InvalidParameter","Resolution is invalid"},
                {"nanobanana","google","{\"promptFeedback\":{\"blockReason\":\"SAFETY\",\"blockReasonMessage\":\"Safety policy\"}}","SAFETY","Safety policy"},
                {"openai-compatible","bearer","{\"success\":false,\"data\":{\"error\":{\"code\":\"model_limit\",\"message\":\"Model limit reached\"}}}","model_limit","Model limit reached"}
        };
        for(String[] c:cases){
            gateway.enqueue(json(200,c[2]));
            JSONObject request=plan("/v1/images/generations","seven channels").put("provider",c[0]).put("auth",c[1]);
            String id=jobs.submit(request,meta("seven channels"),null,true).getString("id");
            assertEquals("POST",take().getMethod());eventually(()->!jobs.hasWork());
            JSONObject row=view(id);
            assertEquals(c[0],JobLedger.FAILED,row.getString("phase"));
            assertEquals(JobFailure.RESPONSE,row.getString("errorSource"));
            assertEquals(c[3],row.getString("errorCode"));assertEquals(c[4],row.getString("errorReason"));
            assertFalse(row.getBoolean("canRetrieve"));assertTrue(row.getBoolean("autoBlocked"));
        }
        jobs.foreground();assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));
        assertEquals(cases.length,gateway.getRequestCount());
    }
    @Test public void httpDiagnosticsAreSanitizedDurableAndDoNotChangePostAmbiguity()throws Exception{
        String prompt="offline fixture prompt phrase", signed="https://signed.example/image?sig=offline-fixture-signature";
        String encoded="R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
        JSONObject error=new JSONObject().put("code","model_unavailable").put("message",
                "Rejected "+KEY+"; "+prompt+"; "+signed+"; "+encoded+"; Bearer short-token")
                .put("details",new JSONObject().put("request_body","body-fixture-never-copy"));
        gateway.enqueue(json(422,new JSONObject().put("error",error).toString()));
        gateway.enqueue(json(503,"<html><title>proxy-marker</title></html>"));
        gateway.enqueue(json(200,"{\"error\":{\"code\":\"overload\",\"message\":\"<script>message-marker</script>\"}}"));
        String[] ids=new String[3];
        for(int i=0;i<ids.length;i++){
            ids[i]=accepted(prompt).getString("id");
            assertEquals("POST",take().getMethod());eventually(()->!jobs.hasWork());
        }
        jobs.closeFixture();jobs=owner(new Journal(context,media));jobs.foreground();
        JSONObject rejected=view(ids[0]), unavailable=view(ids[1]), unsafe=view(ids[2]);
        assertEquals(JobLedger.FAILED,rejected.getString("phase"));
        assertEquals(JobFailure.HTTP,rejected.getString("errorSource"));assertEquals("422",rejected.getString("errorCode"));
        assertTrue(rejected.getString("errorReason").contains("Rejected"));
        assertTrue(rejected.getString("errorReason").contains("业务码：model_unavailable"));
        JSONObject stored=new Journal(context,media).job(ids[0]);
        for(String field:new String[]{"error","errorReason","errorCode"})for(String forbidden:new String[]{KEY,prompt,signed,"offline-fixture-signature",encoded,"short-token","body-fixture-never-copy"}){
            assertFalse(rejected.getString(field).contains(forbidden));assertFalse(stored.getString(field).contains(forbidden));
        }
        assertEquals(JobLedger.UNKNOWN,unavailable.getString("phase"));
        assertEquals(JobFailure.HTTP,unavailable.getString("errorSource"));assertEquals("503",unavailable.getString("errorCode"));
        assertTrue(unavailable.getString("error").contains("不会自动重发"));assertFalse(unavailable.toString().contains("proxy-marker"));
        assertEquals(JobLedger.FAILED,unsafe.getString("phase"));assertEquals("overload",unsafe.getString("errorCode"));
        assertTrue(unsafe.getString("errorReason").contains("未提供可安全显示的原因"));assertFalse(unsafe.toString().contains("message-marker"));
        for(String id:ids){assertFalse(view(id).getBoolean("canRetrieve"));assertThrows(IllegalStateException.class,()->jobs.retrieve(id,true));}
        assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));assertEquals(3,gateway.getRequestCount());
    }
    @Test public void neutralErrorSentinelsDoNotOverrideImagesOrOriginalReceipts()throws Exception{
        String data=Base64.getEncoder().encodeToString(IMAGE);
        for(String neutral:new String[]{"\"\"","{}","0"}){
            gateway.enqueue(json(200,"{\"error\":"+neutral+",\"data\":[{\"b64_json\":\""+data+"\"}]}"));
            String id=accepted("good image").getString("id");
            assertEquals("POST",take().getMethod());eventually(()->!jobs.hasWork());
            assertNotNull(journal.artwork(id));
        }
        gateway.enqueue(json(202,"{\"error\":{},\"job_id\":\"accepted-456\",\"status_url\":\"/status/accepted-456\"}"));
        gateway.enqueue(raw(IMAGE));
        String id=accepted("good receipt").getString("id");
        assertEquals("POST",take().getMethod());RecordedRequest query=take();
        assertEquals("GET",query.getMethod());assertEquals("/status/accepted-456",query.getPath());
        eventually(()->!jobs.hasWork());assertNotNull(journal.artwork(id));assertEquals(5,gateway.getRequestCount());
    }
    @Test public void httpFailureWithOnlyBusinessCodeRetainsSafeCodeInReason()throws Exception{
        gateway.enqueue(json(429,"{\"error\":{\"code\":\"quota_exceeded\"}}"));
        String id=accepted("coded response").getString("id");
        assertEquals("POST",take().getMethod());eventually(()->!jobs.hasWork());
        JSONObject row=view(id);
        assertEquals(JobLedger.FAILED,row.getString("phase"));assertEquals("429",row.getString("errorCode"));
        assertTrue(row.getString("errorReason").contains("未提供可安全显示的错误原因"));
        assertTrue(row.getString("errorReason").contains("业务码：quota_exceeded"));
        assertEquals(1,gateway.getRequestCount());
    }
    @Test public void originalTaskTerminalFailureIsDurableAndStopsQueries()throws Exception{
        gateway.enqueue(json(202,"{\"job_id\":\"original-123\",\"status_url\":\"/status/original-123\"}"));
        gateway.enqueue(json(200,"{\"data\":{\"job_id\":\"original-123\",\"status\":\"failed\",\"fail_reason\":\"Upstream renderer rejected the input\"}}"));
        String id=accepted("async task").getString("id");
        assertEquals("POST",take().getMethod());RecordedRequest query=take();
        assertEquals("GET",query.getMethod());assertEquals("/status/original-123",query.getPath());
        eventually(()->!jobs.hasWork());jobs.closeFixture();jobs=owner(new Journal(context,media));jobs.foreground();
        JSONObject row=view(id);
        assertEquals(JobLedger.FAILED,row.getString("phase"));assertEquals("original-123",row.getString("remoteId"));
        assertEquals(JobFailure.TASK,row.getString("errorSource"));assertEquals("failed",row.getString("errorCode"));
        assertEquals("Upstream renderer rejected the input",row.getString("errorReason"));
        assertFalse(row.getBoolean("canRetrieve"));assertThrows(IllegalStateException.class,()->jobs.retrieve(id,true));
        assertFalse(new Journal(context,media).job(id).has("statusUrl"));
        assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));assertEquals(2,gateway.getRequestCount());
    }
    @Test public void legacyReceiptRetainsSafeErrorWithoutInventingItsSource()throws Exception{
        JSONObject legacy=new JSONObject().put("id",UUID.randomUUID().toString()).put("phase",JobLedger.FAILED)
                .put("provider","agnes").put("error","旧记录没有原任务链接。");
        JSONObject row=Journal.jobView(legacy,false);
        assertEquals("旧记录没有原任务链接。",row.getString("error"));
        for(String field:new String[]{"errorSource","errorReason","errorCode"})assertEquals("",row.getString(field));
        assertFalse(row.getBoolean("canRetrieve"));
        legacy.put("error","<html>legacy-raw-body</html>");
        assertFalse(Journal.jobView(legacy,false).has("error"));
    }
    @Test public void statusLookupDoesNotPollUnknownConflictingOrOtherJobState()throws Exception{
        String[] bodies={"{\"status\":\"processing other things\"}",
                "{\"status\":\"running\",\"data\":{\"state\":\"cancelled\"}}",
                "{\"data\":{\"state\":\"processing\",\"job_id\":\"other-job\"}}"};
        for(int i=0;i<bodies.length;i++){
            gateway.enqueue(json(202,"{\"job_id\":\"target-job\",\"status_url\":\"/status/target\"}"));
            gateway.enqueue(json(i==1?202:200,bodies[i]));
            String id=accepted("terminal fixture "+i).getString("id");
            assertEquals("POST",take().getMethod());assertEquals("GET",take().getMethod());
            eventually(()->!jobs.hasWork());
            JSONObject row=view(id);assertTrue(row.getBoolean("autoBlocked"));
            if(i==1){
                assertEquals(JobLedger.FAILED,row.getString("phase"));assertFalse(row.getBoolean("canRetrieve"));
                assertEquals(JobFailure.TASK,row.getString("errorSource"));assertEquals("cancelled",row.getString("errorCode"));
                assertTrue(row.getString("errorReason").contains("未提供可安全显示的原因"));
            }else{
                assertEquals(JobLedger.REMOTE,row.getString("phase"));assertTrue(row.getBoolean("canRetrieve"));
                assertEquals(JobFailure.NO_RESPONSE,row.getString("errorSource"));
            }
            assertNull(journal.artwork(id));
        }
        assertEquals(6,gateway.getRequestCount());
    }
    @Test public void idOnlyOrCrossOriginStatusIsDurableButNeverGuessesOrRetriesPost()throws Exception{
        // A valid acknowledged ID in a 200 or 202 is useful even without a usable status address.
        gateway.enqueue(json(200,"{\"data\":{\"task_id\":\"known-no-route\"}}"));
        gateway.enqueue(json(202,"{\"job_id\":\"known-wrong-origin\",\"status_url\":\"https://other.studio.test/status\"}"));
        String first=accepted("accepted with no query route").getString("id");
        String second=accepted("accepted with untrusted query route").getString("id");
        for(int i=0;i<2;i++)assertEquals("POST",take().getMethod());
        eventually(()->!jobs.hasWork());
        jobs.closeFixture();jobs=owner(new Journal(context,media));jobs.foreground();jobs.foreground();
        for(String id:new String[]{first,second}){
            JSONObject row=view(id);
            assertTrue(row.getString("remoteId").startsWith("known-"));
            assertEquals(JobLedger.REMOTE,row.getString("phase"));assertFalse(row.getBoolean("active"));
            assertFalse(row.getBoolean("canRetrieve"));assertEquals(RemoteReply.NO_STATUS,row.getString("error"));
            assertFalse(journal.job(id).has("statusUrl"));
            assertThrows(IllegalStateException.class,()->jobs.retrieve(id,true));
        }
        assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));assertEquals(2,gateway.getRequestCount());
    }
    @Test public void transientDownloadStopsAtWindowAndNewProcessOnlyResumesSavedGet()throws Exception{
        CopyOnWriteArrayList<Long> waits=new CopyOnWriteArrayList<>();
        jobs.closeFixture();jobs=owner(journal,waits::add);
        String location=origin+"/ready.png";
        gateway.enqueue(json(200,"{\"data\":[{\"url\":\""+location+"\"}]}"));
        for(int i=0;i<7;i++)gateway.enqueue(json(503,"{}"));
        String id=accepted("signed result").getString("id");
        assertEquals("POST",take().getMethod());
        for(int i=0;i<7;i++)assertEquals("GET",take().getMethod());
        eventually(()->!jobs.hasWork());assertEquals(6,waits.size());
        for(int i=1;i<waits.size();i++)assertTrue(waits.get(i)>waits.get(i-1));
        JSONObject deferred=view(id);assertEquals(JobLedger.DOWNLOADING,deferred.getString("phase"));
        assertFalse(deferred.getBoolean("active"));assertTrue(deferred.getBoolean("canRetrieve"));
        assertFalse(deferred.getBoolean("autoBlocked"));
        assertEquals(location,journal.job(id).getString("url"));assertFalse(deferred.toString().contains(location));
        jobs.closeFixture();jobs=owner(new Journal(context,media));gateway.enqueue(raw(IMAGE));
        jobs.foreground();jobs.foreground();assertEquals("GET",take().getMethod());
        eventually(()->!jobs.hasWork());assertEquals(9,gateway.getRequestCount());assertNotNull(journal.artwork(id));
    }
    @Test public void acceptedReceiptSurvivesTruncatedResponseBody()throws Exception{
        String partial="{\"task_id\":\"accepted-original\",\"ignored\":\"";
        gateway.enqueue(json(202,partial).addHeader("Location","/tasks/accepted-original")
                .setHeader("Content-Length",partial.length()+2000).setSocketPolicy(SocketPolicy.DISCONNECT_AT_END));
        gateway.enqueue(json(200,"{\"task_id\":\"accepted-original\",\"image_url\":\""+origin+"/original.png\"}"));
        gateway.enqueue(raw(IMAGE).setHeadersDelay(1200,TimeUnit.MILLISECONDS));
        String id=accepted("acknowledged before the connection broke").getString("id");
        assertEquals("POST",take().getMethod());RecordedRequest status=take();
        assertEquals("GET",status.getMethod());assertEquals("/tasks/accepted-original",status.getPath());
        RecordedRequest image=take();assertEquals("GET",image.getMethod());assertEquals("/original.png",image.getPath());
        JSONObject checkpoint=new Journal(context,media).job(id);
        assertNotNull(checkpoint);assertEquals("accepted-original",checkpoint.getString("remoteId"));
        assertEquals(origin+"/original.png",checkpoint.getString("url"));
        eventually(()->journal.artwork(id)!=null&&!jobs.hasWork());assertEquals(3,gateway.getRequestCount());
    }
    @Test public void http200CheckpointAndRetryAfterSurviveTruncatedBody()throws Exception{
        String partial="{\"taskId\":\"original-200\",\"status_url\":\"/tasks/original-200\",\"ignored\":\"";
        gateway.enqueue(json(200,partial).setHeader("Retry-After","1801")
                .setHeader("Content-Length",partial.length()+2048).setSocketPolicy(SocketPolicy.DISCONNECT_AT_END));
        String id=accepted("known HTTP 200 receipt").getString("id");
        assertEquals("POST",take().getMethod());eventually(()->!jobs.hasWork());
        JSONObject row=new Journal(context,media).job(id);
        assertEquals("original-200",row.getString("remoteId"));assertEquals(origin+"/tasks/original-200",row.getString("statusUrl"));
        assertTrue(row.getLong("retryNotBefore")>System.currentTimeMillis()+800_000L);
        jobs.closeFixture();jobs=owner(new Journal(context,media));jobs.foreground();
        assertTrue(view(id).getBoolean("canRetrieve"));assertFalse(view(id).optBoolean("retryScheduled"));
        assertNull(gateway.takeRequest(300,TimeUnit.MILLISECONDS));assertEquals(1,gateway.getRequestCount());
    }
    @Test public void truncatedHttp200WithUntrustedStatusDoesNotGuessOrReplay()throws Exception{
        String partial="{\"taskId\":\"id-without-safe-route\",\"status_url\":\"https://other.studio.test/tasks/not-ours\",\"ignored\":\"";
        gateway.enqueue(json(200,partial).setHeader("Location","http://jobs.studio.test/unsafe")
                .setHeader("Content-Length",partial.length()+2048).setSocketPolicy(SocketPolicy.DISCONNECT_AT_END));
        String id=accepted("do not guess from incomplete HTTP 200").getString("id");
        assertEquals("POST",take().getMethod());eventually(()->!jobs.hasWork());
        jobs.closeFixture();jobs=owner(new Journal(context,media));jobs.foreground();
        assertEquals(JobLedger.UNKNOWN,view(id).getString("phase"));assertFalse(view(id).getBoolean("canRetrieve"));
        assertNull(gateway.takeRequest(300,TimeUnit.MILLISECONDS));assertEquals(1,gateway.getRequestCount());
    }
    @Test public void deferredStatusResumesOnSameProcessForegroundWithoutPost()throws Exception{
        jobs.closeFixture();jobs=owner(journal,millis->{});jobs.foreground();
        gateway.enqueue(json(202,"{\"task_id\":\"deferred-original\",\"status_url\":\"/tasks/deferred-original\"}"));
        for(int i=0;i<7;i++)gateway.enqueue(json(520,"{}"));
        String id=accepted("foreground recovery").getString("id");assertEquals("POST",take().getMethod());
        for(int i=0;i<7;i++)assertEquals("GET",take().getMethod());
        eventually(()->!jobs.hasWork());assertEquals(JobLedger.REMOTE,view(id).getString("phase"));
        gateway.enqueue(raw(IMAGE));jobs.state(true);jobs.state(true);
        assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS)); // UI polling does not retry.
        jobs.foreground();jobs.foreground();RecordedRequest read=take();
        assertEquals("GET",read.getMethod());assertEquals("/tasks/deferred-original",read.getPath());
        eventually(()->journal.artwork(id)!=null&&!jobs.hasWork());assertEquals(9,gateway.getRequestCount());
    }
    @Test public void boundedBackgroundContinuationDoesNotLoopOrReplayPost()throws Exception{
        jobs.closeFixture();jobs=owner(journal,millis->{},100L);jobs.foreground();
        String url=origin+"/existing.png";
        gateway.enqueue(json(200,"{\"image_url\":\""+url+"\"}"));
        for(int i=0;i<14;i++)gateway.enqueue(json(i%2==0?429:502,"{}"));
        String id=accepted("bounded background retries").getString("id");assertEquals("POST",take().getMethod());
        for(int i=0;i<14;i++){
            RecordedRequest r=take();assertEquals("GET",r.getMethod());assertEquals("/existing.png",r.getPath());
        }
        eventually(()->!jobs.hasWork());
        for(int i=0;i<3;i++)assertTrue(jobs.state(true).getJSONArray("jobs").getJSONObject(0).getBoolean("canRetrieve"));
        assertNull(gateway.takeRequest(300,TimeUnit.MILLISECONDS));assertEquals(15,gateway.getRequestCount());
        assertEquals(url,journal.job(id).getString("url"));assertFalse(view(id).getBoolean("autoBlocked"));
    }
    @Test public void retryAfterPersistsAcrossOwnerRestart()throws Exception{
        jobs.closeFixture();jobs=owner(journal,millis->fail("long Retry-After must not hold a worker"));
        gateway.enqueue(json(200,"{\"image_url\":\""+origin+"/later.png\"}"));
        gateway.enqueue(json(429,"{}").setHeader("Retry-After","1801"));
        String id=accepted("retry after restart").getString("id");assertEquals("POST",take().getMethod());
        assertEquals("GET",take().getMethod());eventually(()->!jobs.hasWork());
        assertTrue(new Journal(context,media).job(id).getLong("retryNotBefore")>System.currentTimeMillis()+800_000L);
        jobs.closeFixture();jobs=owner(new Journal(context,media));jobs.foreground();jobs.state(true);
        assertThrows(IllegalStateException.class,()->jobs.retrieve(id,true));
        assertFalse(view(id).getBoolean("autoBlocked"));assertTrue(view(id).getBoolean("canRetrieve"));
        assertFalse(view(id).has("retryNotBefore"));
        assertNull(gateway.takeRequest(300,TimeUnit.MILLISECONDS));assertEquals(2,gateway.getRequestCount());
    }
    @Test public void trustedThreeHundredSecondWaitProtectsOriginalWithoutEarlyGetOrPost()throws Exception{
        jobs.closeFixture();jobs=owner(journal,millis->fail("a long delay must not occupy a worker"));
        gateway.enqueue(json(202,"{\"task_id\":\"long-original\",\"status_url\":\"/tasks/long-original\"}").setHeader("Retry-After","300"));
        String id=accepted("long original").getString("id");assertEquals("POST",take().getMethod());
        eventually(()->!jobs.hasWork()&&view(id).optBoolean("retryScheduled"));
        JSONObject saved=new Journal(context,media).job(id);
        long due=saved.getLong("retryNotBefore"),deadline=saved.getLong("reservedPollUntil");
        assertEquals(due,saved.getLong(ReadRetry.TRUSTED_POLL_NOT_BEFORE));
        assertTrue(due>System.currentTimeMillis()+290_000L);assertTrue(deadline>=due);
        jobs.foreground();jobs.foreground();jobs.state(true);
        assertTrue(jobs.needsForegroundService());assertEquals(deadline,journal.job(id).getLong("reservedPollUntil"));
        assertThrows(IllegalStateException.class,()->jobs.retrieve(id,true));
        assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));assertEquals(1,gateway.getRequestCount());
        jobs.closeFixture();jobs=owner(new Journal(context,media));jobs.foreground();
        assertTrue(jobs.needsForegroundService());assertEquals(deadline,journal.job(id).getLong("reservedPollUntil"));
        assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));assertEquals(1,gateway.getRequestCount());
    }
    @Test public void untrustedAndOverLimitWaitsRemainPassive()throws Exception{
        jobs.closeFixture();jobs=owner(journal,millis->fail("a long delay must not occupy a worker"));
        gateway.enqueue(json(202,"{\"task_id\":\"over-limit\",\"status_url\":\"/tasks/over-limit\"}").setHeader("Retry-After","301"));
        String over=accepted("over the five minute limit").getString("id");assertEquals("POST",take().getMethod());
        eventually(()->!jobs.hasWork()&&view(over).optBoolean("retryScheduled"));assertFalse(jobs.needsForegroundService());
        assertFalse(journal.job(over).has(ReadRetry.TRUSTED_POLL_NOT_BEFORE));
        gateway.enqueue(json(202,"{\"task_id\":\"transient\",\"status_url\":\"/tasks/transient\"}"));
        gateway.enqueue(json(429,"{}").setHeader("Retry-After","300"));
        String transientId=accepted("ordinary service throttling").getString("id");assertEquals("POST",take().getMethod());
        assertEquals("GET",take().getMethod());
        eventually(()->!jobs.hasWork()&&view(transientId).optBoolean("retryScheduled"));
        JSONObject overRow=journal.job(over),throttled=journal.job(transientId);
        assertEquals(overRow.getLong("retryNotBefore"),overRow.getLong(ReadRetry.LONG_RETRY_NOT_BEFORE));
        assertEquals(throttled.getLong("retryNotBefore"),throttled.getLong(ReadRetry.LONG_RETRY_NOT_BEFORE));
        assertFalse(throttled.has(ReadRetry.TRUSTED_POLL_NOT_BEFORE));assertFalse(jobs.needsForegroundService());
        long late=Math.min(overRow.getLong("retryNotBefore"),throttled.getLong("retryNotBefore"))-10_000L;
        jobs.closeFixture();jobs=owner(null,new Journal(context,media),Thread::sleep,30_000L,120_000L,300_000L,900_000L,()->late);
        jobs.foreground();jobs.foreground();assertFalse(jobs.needsForegroundService());
        assertTrue(view(over).optBoolean("retryScheduled"));assertTrue(view(transientId).optBoolean("retryScheduled"));
        assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));assertEquals(3,gateway.getRequestCount());
    }
    @Test public void protectedTimerReadsAndDownloadsOnlyOnceWithoutForeground()throws Exception{
        jobs.closeFixture();jobs=owner(null,journal,Thread::sleep,30_000L,100L,3000L,10_000L,System::currentTimeMillis);
        JSONObject receipt=pendingStatus("timer-original");String id=receipt.getString("id");
        long due=System.currentTimeMillis()+1000L;journal.pending(trustedDue(receipt,due));
        gateway.enqueue(json(200,"{\"task_id\":\"timer-original\",\"image_url\":\""+origin+"/timer-original.png\"}"));
        gateway.enqueue(raw(IMAGE));jobs.foreground();jobs.foreground();
        assertTrue(view(id).optBoolean("retryScheduled"));assertTrue(jobs.needsForegroundService());
        assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));
        RecordedRequest status=take();assertEquals("GET",status.getMethod());assertEquals("/tasks/timer-original",status.getPath());
        assertTrue(System.currentTimeMillis()>=due);RecordedRequest image=take();
        assertEquals("GET",image.getMethod());assertEquals("/timer-original.png",image.getPath());
        eventually(()->journal.artwork(id)!=null&&!jobs.needsForegroundService());
        assertEquals(2,gateway.getRequestCount());
    }
    @Test public void successiveTrustedHintsShareOneDurableFiveMinuteDeadline()throws Exception{
        AtomicLong wall=new AtomicLong(System.currentTimeMillis());long start=wall.get();
        jobs.closeFixture();jobs=owner(null,journal,Thread::sleep,30_000L,120_000L,300_000L,900_000L,wall::get);
        JSONObject receipt=pendingStatus("several-hints");String id=receipt.getString("id");
        journal.pending(trustedDue(receipt,start+125_000L));jobs.foreground();
        assertTrue(jobs.needsForegroundService());long deadline=journal.job(id).getLong("reservedPollUntil");
        assertEquals(start+300_000L,deadline);
        // Simulate the durable output of a successful, still-pending same-order GET at the first due time.
        wall.set(start+125_000L);journal.transition(id,JobLedger.REMOTE,trustedDue(journal.job(id),start+255_000L));
        jobs.foreground();jobs.foreground();assertTrue(jobs.needsForegroundService());
        assertEquals(deadline,journal.job(id).getLong("reservedPollUntil"));
        jobs.closeFixture();jobs=owner(null,new Journal(context,media),Thread::sleep,30_000L,120_000L,300_000L,900_000L,wall::get);
        jobs.foreground();assertTrue(jobs.needsForegroundService());
        wall.set(start+255_000L);journal.transition(id,JobLedger.REMOTE,trustedDue(journal.job(id),start+385_000L));
        jobs.foreground();jobs.foreground();assertFalse(jobs.needsForegroundService());
        assertTrue(view(id).optBoolean("retryScheduled"));assertEquals(deadline,journal.job(id).getLong("reservedPollUntil"));
        assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));assertEquals(0,gateway.getRequestCount());
    }
    @Test public void successfulPendingGetExtendsProtectionOnlyWithinExistingDeadline()throws Exception{
        jobs.closeFixture();jobs=owner(journal,millis->fail("a long delay must not occupy a worker"));
        long now=System.currentTimeMillis(),end=now+175_000L;
        JSONObject row=pendingStatus("second-trusted-wait").put("confirmedAt",now-124_000L).put("reservedPollUntil",end);
        String id=row.getString("id");
        // This is the final second of a first 125s wait; the real GET supplies the next 130s wait.
        journal.pending(trustedDue(row,now+1000L));
        gateway.enqueue(json(200,"{\"task_id\":\"second-trusted-wait\",\"status\":\"pending\"}").setHeader("Retry-After","130"));
        jobs.foreground();assertTrue(jobs.needsForegroundService());
        RecordedRequest status=take();assertEquals("GET",status.getMethod());assertEquals("/tasks/second-trusted-wait",status.getPath());
        eventually(()->!jobs.hasWork()&&view(id).optBoolean("retryScheduled"));
        JSONObject next=journal.job(id);assertTrue(next.getLong("retryNotBefore")>now+125_000L);
        assertEquals(next.getLong("retryNotBefore"),next.getLong(ReadRetry.TRUSTED_POLL_NOT_BEFORE));
        assertEquals(end,next.getLong("reservedPollUntil"));assertTrue(jobs.needsForegroundService());
        jobs.foreground();assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));assertEquals(1,gateway.getRequestCount());
    }
    @Test @LooperMode(LooperMode.Mode.PAUSED)
    public void trustedWaitCpuLeaseEndsAtHardCapAndReleasesWhenForgottenOrDetached()throws Exception{
        jobs.closeFixture();jobs=owner(context,journal,Thread::sleep,30_000L,120_000L,300_000L,900_000L,System::currentTimeMillis);
        ShadowPowerManager.clearWakeLocks();long now=System.currentTimeMillis();
        JSONObject receipt=pendingStatus("bounded-cpu").put("confirmedAt",now-StudioJobs.POLL_CPU_WINDOW_MS+1000L);
        String id=receipt.getString("id");journal.pending(trustedDue(receipt,now+200_000L));
        StudioWorkService attached=new StudioWorkService();jobs.attach(attached);jobs.foreground();
        PowerManager.WakeLock held=ShadowPowerManager.getLatestWakeLock();
        assertNotNull(held);assertTrue(held.isHeld());
        ShadowSystemClock.advanceBy(Duration.ofMillis(1100L));assertFalse(held.isHeld());
        jobs.foreground();jobs.foreground();assertSame(held,ShadowPowerManager.getLatestWakeLock());
        assertFalse(held.isHeld());assertTrue(jobs.needsForegroundService());assertTrue(jobs.forget(id));
        long later=System.currentTimeMillis();
        JSONObject second=pendingStatus("release-early").put("confirmedAt",later);
        // The owner is initialized, so insert the next locally recorded handle directly into the current ledger.
        jobs.detach(attached);jobs.closeFixture();journal.pending(trustedDue(second,later+200_000L));
        jobs=owner(context,new Journal(context,media),Thread::sleep,30_000L,120_000L,300_000L,900_000L,System::currentTimeMillis);
        jobs.attach(attached);jobs.foreground();PowerManager.WakeLock secondLock=ShadowPowerManager.getLatestWakeLock();
        assertNotSame(held,secondLock);assertTrue(secondLock.isHeld());
        jobs.detach(attached);assertFalse(secondLock.isHeld());
        jobs.attach(attached);jobs.foreground();assertFalse(secondLock.isHeld());
        assertTrue(jobs.forget(second.getString("id")));assertFalse(jobs.needsForegroundService());
        assertNull(gateway.takeRequest(100,TimeUnit.MILLISECONDS));
    }
    @Test public void normalPendingShortWaitUsesAttachedServiceAndReleasesBeforeTerminal()throws Exception{
        jobs.closeFixture();ShadowPowerManager.clearWakeLocks();
        CountDownLatch waiting=new CountDownLatch(1),proceed=new CountDownLatch(1);
        jobs=owner(context,journal,millis->{
            assertEquals(5000L,millis);waiting.countDown();
            if(!proceed.await(5,TimeUnit.SECONDS))throw new InterruptedException("fixture wait did not release");
        },30_000L,120_000L,300_000L,900_000L,System::currentTimeMillis);
        StudioWorkService attached=new StudioWorkService();jobs.attach(attached);
        gateway.enqueue(json(202,"{\"task_id\":\"short-original\",\"status_url\":\"/tasks/short-original\"}"));
        gateway.enqueue(json(200,"{\"task_id\":\"short-original\",\"status\":\"pending\"}"));
        gateway.enqueue(raw(IMAGE));
        String id=accepted("normal confirmed short wait").getString("id");
        try{
            assertEquals("POST",take().getMethod());assertEquals("GET",take().getMethod());
            assertTrue(waiting.await(5,TimeUnit.SECONDS));
            PowerManager.WakeLock pauseLock=ShadowPowerManager.getLatestWakeLock();
            assertNotNull(pauseLock);assertTrue(pauseLock.isHeld());
            jobs.foreground();jobs.foreground();assertSame(pauseLock,ShadowPowerManager.getLatestWakeLock());
            proceed.countDown();assertEquals("GET",take().getMethod());
            eventually(()->journal.artwork(id)!=null&&!jobs.hasWork());assertFalse(pauseLock.isHeld());
            assertEquals(3,gateway.getRequestCount());
        }finally{proceed.countDown();jobs.detach(attached);}
    }
    private JSONObject pendingStatus(String remote)throws Exception{
        return receipt(JobLedger.REMOTE).put("remoteId",remote).put("statusUrl",origin+"/tasks/"+remote);
    }
    private static JSONObject trustedDue(JSONObject row,long due)throws Exception{
        return row.put("retryNotBefore",due).put(ReadRetry.LONG_RETRY_NOT_BEFORE,due).put(ReadRetry.TRUSTED_POLL_NOT_BEFORE,due);
    }
    @Test public void passiveBackoffDoesNotKeepServiceAndReadsOriginalWhenDue()throws Exception{
        jobs.closeFixture();jobs=owner(journal,Thread::sleep,100L,300L,4000L);
        JSONObject receipt=receipt(JobLedger.REMOTE).put("remoteId","already-submitted")
                .put("statusUrl",origin+"/tasks/already-submitted");
        String id=receipt.getString("id");
        gateway.enqueue(raw(IMAGE));
        long due=System.currentTimeMillis()+1400L;
        journal.pending(receipt.put("retryNotBefore",due));
        jobs.foreground();jobs.foreground();
        assertTrue(view(id).getBoolean("retryScheduled"));assertFalse(jobs.needsForegroundService());
        assertThrows(IllegalStateException.class,()->jobs.retrieve(id,true));
        assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS)); // No early GET or paid POST.
        eventually(()->due-System.currentTimeMillis()<=220L);
        jobs.foreground(); // In the short tail of a long delay, it must remain passive.
        assertFalse(jobs.needsForegroundService());
        RecordedRequest result=take();
        assertEquals("GET",result.getMethod());assertEquals("/tasks/already-submitted",result.getPath());
        eventually(()->journal.artwork(id)!=null&&!jobs.hasWork());assertEquals(1,gateway.getRequestCount());
    }
    @Test public void passiveBackgroundContinuationUsesOnlyOneAdditionalWindow()throws Exception{
        jobs.closeFixture();jobs=owner(journal,millis->{},900L,50L,5000L);jobs.foreground();
        String url=origin+"/passive-retry.png";
        gateway.enqueue(json(200,"{\"image_url\":\""+url+"\"}"));
        for(int i=0;i<14;i++)gateway.enqueue(json(520,"{}"));
        String id=accepted("one passive retry window").getString("id");
        assertEquals("POST",take().getMethod());
        for(int i=0;i<7;i++)assertEquals("GET",take().getMethod());
        eventually(()->view(id).optBoolean("retryScheduled")&&!jobs.hasWork());
        assertFalse(jobs.needsForegroundService());jobs.foreground();assertFalse(jobs.needsForegroundService());
        for(int i=0;i<7;i++){
            RecordedRequest read=take();assertEquals("GET",read.getMethod());assertEquals("/passive-retry.png",read.getPath());
        }
        eventually(()->!jobs.hasWork());
        assertFalse(view(id).optBoolean("retryScheduled"));assertFalse(jobs.needsForegroundService());
        assertEquals(url,journal.job(id).getString("url"));assertEquals(15,gateway.getRequestCount());
    }
    @Test public void confirmedWaitingTicketDeduplicatesAndKeepsItsOwnSnapshot()throws Exception{
        JSONObject one=waitingPlan("frozen first"), two=waitingPlan("frozen second"), drop=waitingPlan("cancelled");
        String id=freeze(one), next=freeze(two), cancelled=freeze(drop);
        assertTrue(journal.waiting.cancel(cancelled));
        assertThrows(IllegalStateException.class,()->jobs.submit(drop,meta("x"),cancelled,true));
        assertThrows(IllegalArgumentException.class,()->jobs.submit(two,meta("x"),id,true));
        CountDownLatch release=new CountDownLatch(1);
        gateway.setDispatcher(new Dispatcher(){@Override public MockResponse dispatch(RecordedRequest req)throws InterruptedException{
            release.await(15,TimeUnit.SECONDS);return raw(IMAGE);
        }});
        try{
            assertEquals(id,jobs.submit(one,meta("caller metadata not used"),id,true).getString("id"));
            RecordedRequest first=take();assertEquals("frozen first",new JSONObject(first.getBody().readUtf8()).getString("prompt"));
            assertFalse(journal.waiting.cancel(id));
            assertEquals("frozen first",journal.job(id).getJSONObject("snapshot").getJSONObject("input").getString("prompt"));
            assertEquals(id,jobs.submit(one,meta("duplicate callback"),id,true).getString("id"));
            assertThrows(IllegalArgumentException.class,()->jobs.submit(two,meta("wrong plan"),id,true));
            assertEquals(next,jobs.submit(two,meta("caller metadata not used"),next,true).getString("id"));
            assertEquals("frozen second",new JSONObject(take().getBody().readUtf8()).getString("prompt"));
            assertNull(gateway.takeRequest(200,TimeUnit.MILLISECONDS));
        }finally{release.countDown();}
        eventually(()->!jobs.hasWork());
        assertEquals("frozen first",journal.artwork(id).getString("prompt"));
        assertEquals("frozen second",journal.artwork(next).getString("prompt"));
        assertEquals("ready",jobs.submit(one,meta("expired bridge callback"),id,true).getString("phase"));
        assertFalse(journal.waiting.cancel(id));assertEquals(0,journal.waiting.load().length());assertEquals(2,gateway.getRequestCount());
    }
    @Test public void legacyDownloadMigratesWithoutBlockingAWaitingTicket()throws Exception{
        JSONObject previous=receipt("download").put("url",origin+"/legacy.png?signature=offline");
        String old=previous.getString("id");journal.pending(previous);
        JSONObject planned=waitingPlan("next manual confirmation");String ticket=freeze(planned);
        CountDownLatch release=new CountDownLatch(1);
        gateway.setDispatcher(new Dispatcher(){@Override public MockResponse dispatch(RecordedRequest req)throws InterruptedException{
            if("GET".equals(req.getMethod()))release.await(15,TimeUnit.SECONDS);
            return raw(IMAGE);
        }});
        try{
            JSONObject prior=view(old);assertEquals(JobLedger.DOWNLOADING,prior.getString("phase"));
            assertFalse(prior.getBoolean("active"));assertTrue(prior.getBoolean("canRetrieve"));
            jobs.state(true);
            assertEquals("GET",take().getMethod());
            JSONObject inFlight=view(old);assertTrue(inFlight.getBoolean("active"));assertFalse(inFlight.getBoolean("canRetrieve"));
            assertTrue(jobs.retrieve(old,true).getBoolean("active"));
            assertNull(journal.pending());assertEquals(ticket,journal.waiting.load().getJSONObject(0).getString("ticket"));
            jobs.submit(planned,meta("not authoritative"),ticket,true);
            assertEquals("POST",take().getMethod());assertNull(gateway.takeRequest(200,TimeUnit.MILLISECONDS));
        }finally{release.countDown();}
        eventually(()->!jobs.hasWork());
        assertNotNull(journal.artwork(old));assertNotNull(journal.artwork(ticket));
        assertEquals(2,journal.list().length());assertEquals(2,gateway.getRequestCount());
    }
    @Test public void migratedLegacyUnknownCannotRetrieveOrBlockIndependentTicket()throws Exception{
        JSONObject previous=receipt(JobLedger.UNKNOWN);String old=previous.getString("id");journal.pending(previous);
        JSONObject planned=waitingPlan("manual confirmation after migration");String ticket=freeze(planned);
        jobs.state(true);
        JSONObject unknown=view(old);assertEquals(JobLedger.UNKNOWN,unknown.getString("phase"));
        assertFalse(unknown.getBoolean("active"));assertFalse(unknown.getBoolean("canRetrieve"));assertNull(journal.pending());
        assertThrows(IllegalStateException.class,()->jobs.retrieve(old,true));
        assertNull(gateway.takeRequest(200,TimeUnit.MILLISECONDS));
        gateway.enqueue(raw(IMAGE));jobs.submit(planned,meta("not authoritative"),ticket,true);
        assertEquals("POST",take().getMethod());eventually(()->!jobs.hasWork());
        assertNotNull(journal.artwork(ticket));assertNotNull(view(old));assertEquals(1,gateway.getRequestCount());
    }
    private JSONObject waitingPlan(String prompt)throws Exception{
        String model="fixture-image-model";
        JSONObject plan=plan("/v1/images/generations",prompt).put("method","POST").put("retryGeneration",false)
                .put("model",model).put("referenceCount",0).put("files",new JSONArray());
        plan.getJSONObject("body").put("model",model);return plan;
    }
    private JSONObject frozenSnapshot(JSONObject plan)throws Exception{
        return new JSONObject().put("id","agnes").put("profile",new JSONObject().put("baseUrl",origin))
                .put("mode",new JSONObject()).put("input",new JSONObject(plan.getJSONObject("body").toString()))
                .put("refs",new JSONArray()).put("plan",plan);
    }
    private String freeze(JSONObject plan)throws Exception{return journal.waiting.enqueue(frozenSnapshot(plan).toString()).getString("ticket");}
    @Test public void confirmedHandoffAdmitsOneFrozenTicketWithoutAnotherActivityOrJsCallback()throws Exception{
        JSONObject plan=waitingPlan("foreground tap then Android Home");gateway.enqueue(raw(IMAGE));
        String legacy=freeze(waitingPlan("old unpaid ticket"));
        JSONObject acceptance=jobs.submitConfirmed(frozenSnapshot(plan).toString(),false);
        String id=acceptance.getString("ticket");assertEquals(id,acceptance.getJSONObject("receipt").getString("id"));
        assertEquals("POST",take().getMethod());eventually(()->journal.artwork(id)!=null&&!jobs.hasWork());
        assertEquals("foreground tap then Android Home",journal.artwork(id).getString("prompt"));
        assertEquals("ready",jobs.submit(plan,new JSONObject(),id,true).getString("phase"));
        jobs.closeFixture();jobs=owner(new Journal(context,media));jobs.foreground();jobs.state(true);
        assertNull(gateway.takeRequest(200,TimeUnit.MILLISECONDS));assertEquals(1,gateway.getRequestCount());
        assertEquals(legacy,journal.waiting.load().getJSONObject(0).getString("ticket"));
    }
    @Test public void confirmedHandoffRejectsDriftBeforePersistingOrSending()throws Exception{
        JSONObject tampered=frozenSnapshot(waitingPlan("approved text"));
        tampered.getJSONObject("plan").getJSONObject("body").put("prompt","changed text");
        assertThrows(IllegalArgumentException.class,()->jobs.submitConfirmed(tampered.toString(),true));
        assertEquals(0,journal.waiting.load().length());assertEquals(0,journal.jobs().length());assertEquals(0,gateway.getRequestCount());
    }
    private JSONObject receipt(String phase)throws Exception{
        return new JSONObject().put("id",UUID.randomUUID().toString()).put("phase",phase).put("origin",origin)
                .put("auth","bearer").put("provider","agnes").put("meta",meta("offline persisted scene"));
    }
}
