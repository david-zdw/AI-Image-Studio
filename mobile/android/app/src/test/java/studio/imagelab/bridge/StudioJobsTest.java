package studio.imagelab.bridge;

import android.content.Context;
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
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(manifest=Config.NONE,sdk=28)
public class StudioJobsTest {
    private static final String HOST="jobs.studio.test", KEY="fixture-only-not-a-real-key";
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
    private StudioJobs owner(Journal store,ReadRetry.Pause pause){
        OkHttpClient.Builder ok=new OkHttpClient.Builder().proxy(Proxy.NO_PROXY).dns(host->Collections.singletonList(loopback))
                .sslSocketFactory(clientTLS.sslSocketFactory(),clientTLS.trustManager());
        return new StudioJobs(null,media,null,store,new StudioHttp(media,scope->KEY,store,ok,pause));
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
            JSONObject row=view(id);assertTrue(row.getBoolean("canRetrieve"));assertTrue(row.getBoolean("autoBlocked"));
            assertEquals(JobLedger.REMOTE,row.getString("phase"));assertNull(journal.artwork(id));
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
        jobs.foreground();assertNull(gateway.takeRequest(150,TimeUnit.MILLISECONDS));
        jobs.closeFixture();jobs=owner(new Journal(context,media));gateway.enqueue(raw(IMAGE));
        jobs.foreground();jobs.foreground();assertEquals("GET",take().getMethod());
        eventually(()->!jobs.hasWork());assertEquals(9,gateway.getRequestCount());assertNotNull(journal.artwork(id));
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
