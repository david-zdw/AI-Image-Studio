package studio.imagelab.bridge;

import android.content.Context;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.UnknownHostException;
import java.nio.file.Files;
import java.util.Base64;
import java.util.Collections;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import okhttp3.OkHttpClient;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import okhttp3.tls.HandshakeCertificates;
import okhttp3.tls.HeldCertificate;
import okio.Buffer;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

/** No external DNS, account or UI. The release gate opts in to real elapsed time, not a fake clock. */
@RunWith(RobolectricTestRunner.class)
@Config(manifest=Config.NONE,sdk=28)
public class AsyncDelivery18Test {
    private static final String PROVIDER="job18.studio.test", CDN="art18.studio.test";
    private static final String POST_PATH="/v1/images/generations", STATUS_PATH="/jobs/confirmed-18", IMAGE_PATH="/art/original.png";
    private static final String FAKE_KEY="public-offline-fixture-key";
    private static final byte[] PNG=Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kS1cAAAAASUVORK5CYII=");
    private static MockResponse json(int code,String body){return new MockResponse().setResponseCode(code).setHeader("Content-Type","application/json").setBody(body);}
    private static long ms(long nanos){return TimeUnit.NANOSECONDS.toMillis(nanos);}

    @Test public void acceptedJobWaitsThenDownloadsOriginalWithoutAVisibleAppOrSecondPost()throws Exception{
        // Production mode uses the full 200-second lease transition (> ordinary 120s backoff).
        // Developer mode is still an end-to-end HTTPS test, using a shorter server hint.
        final boolean longAcceptance="1".equals(System.getenv("STUDIO_LONG_READ_ACCEPTANCE"));
        final int waitSeconds=longAcceptance?200:1;
        InetAddress loop=InetAddress.getByAddress(new byte[]{127,0,0,1});
        HeldCertificate cert=new HeldCertificate.Builder().commonName("offline test")
                .addSubjectAlternativeName(PROVIDER).addSubjectAlternativeName(CDN).build();
        HandshakeCertificates server=new HandshakeCertificates.Builder().heldCertificate(cert).build();
        HandshakeCertificates client=new HandshakeCertificates.Builder().addTrustedCertificate(cert.certificate()).build();
        try(MockWebServer api=new MockWebServer();MockWebServer images=new MockWebServer()){
            api.useHttps(server.sslSocketFactory(),false);api.start(loop,0);
            images.useHttps(server.sslSocketFactory(),false);images.start(loop,0);
            String origin="https://"+PROVIDER+":"+api.getPort();
            String image="https://"+CDN+":"+images.getPort()+IMAGE_PATH;
            AtomicInteger numPolls=new AtomicInteger();CountDownLatch firstStatus=new CountDownLatch(1);
            AtomicLong receiptAt=new AtomicLong(),pendingAt=new AtomicLong(),readyAt=new AtomicLong(),downloadAt=new AtomicLong();
            api.setDispatcher(new Dispatcher(){@Override public MockResponse dispatch(RecordedRequest r){
                if(POST_PATH.equals(r.getPath())&&"POST".equals(r.getMethod())){
                    receiptAt.set(System.nanoTime());return json(202,"{\"task_id\":\"confirmed-18\"}").addHeader("Location",STATUS_PATH);
                }
                if(STATUS_PATH.equals(r.getPath())&&"GET".equals(r.getMethod())){
                    int n=numPolls.incrementAndGet();
                    if(n==1){pendingAt.set(System.nanoTime());firstStatus.countDown();return json(200,"{\"task_id\":\"confirmed-18\",\"status\":\"running\"}").addHeader("Retry-After",waitSeconds);}
                    if(n==2){readyAt.set(System.nanoTime());return json(200,"{\"task_id\":\"confirmed-18\",\"status\":\"completed\",\"image_url\":\""+image+"\"}");}
                }
                return json(409,"{}");
            }});
            images.setDispatcher(new Dispatcher(){@Override public MockResponse dispatch(RecordedRequest r){
                if(IMAGE_PATH.equals(r.getPath())&&"GET".equals(r.getMethod())){
                    downloadAt.set(System.nanoTime());return new MockResponse().setHeader("Content-Type","image/png").setBody(new Buffer().write(PNG));
                }
                return json(404,"{}");
            }});
            Context app=RuntimeEnvironment.getApplication();MediaFiles media=new MediaFiles(app);Journal journal=new Journal(app,media);
            assertTrue(journal.p.edit().clear().commit());
            OkHttpClient.Builder transport=new OkHttpClient.Builder().proxy(Proxy.NO_PROXY).dns(h->{
                if(!PROVIDER.equals(h)&&!CDN.equals(h))throw new UnknownHostException("not a fixture host");
                return Collections.singletonList(loop);
            }).sslSocketFactory(client.sslSocketFactory(),client.trustManager());
            StudioHttp net=new StudioHttp(media,scope->{assertEquals("openai-compatible|"+origin,scope);return FAKE_KEY;},journal,transport);
            StudioJobs owner=new StudioJobs(null,media,null,journal,net);
            try{
                owner.foreground(); // App visit and a single explicit confirmation, then no UI or bridge callbacks.
                JSONObject plan=new JSONObject().put("provider","openai-compatible").put("url",origin+POST_PATH)
                        .put("credentialOrigin",origin).put("auth","bearer").put("encoding","json")
                        .put("body",new JSONObject().put("prompt","offline fixture"));
                String id=owner.submit(plan,new JSONObject(),null,true).getString("id");
                assertTrue("original status endpoint was never reached",firstStatus.await(15,TimeUnit.SECONDS));
                if(longAcceptance){
                    long by=System.nanoTime()+TimeUnit.SECONDS.toNanos(8);
                    while(owner.hasWork()&&System.nanoTime()<by)Thread.sleep(15);
                    assertFalse("200s server gate must free its worker",owner.hasWork());
                    assertTrue("the recognized 200s wait still needs the native service",owner.needsForegroundService());
                    JSONObject saved=new Journal(app,media).job(id);
                    assertEquals(JobLedger.REMOTE,saved.getString("phase"));assertEquals(origin+STATUS_PATH,saved.getString("statusUrl"));
                    assertEquals("confirmed-18",saved.getString("remoteId"));assertNull(journal.artwork(id));
                }
                // Reading the on-disk journal has no recovery side effects; in particular do not call foreground/retrieve/state(true).
                long deadline=pendingAt.get()+TimeUnit.SECONDS.toNanos(waitSeconds+25L);
                while((journal.artwork(id)==null||owner.hasWork())&&System.nanoTime()<deadline)Thread.sleep(40);
                long savedAt=System.nanoTime();Journal reopened=new Journal(app,media);JSONObject item=reopened.artwork(id);
                assertNotNull("original not durably catalogued without opening app",item);assertNull(reopened.job(id));assertEquals(1,reopened.list().length());
                assertArrayEquals(PNG,Files.readAllBytes(media.get(item.getJSONObject("media").getString("file")).toPath()));
                assertFalse(owner.needsForegroundService());
                assertEquals(3,api.getRequestCount());assertEquals(1,images.getRequestCount());
                for(String path:new String[]{POST_PATH,STATUS_PATH,STATUS_PATH}){
                    RecordedRequest r=api.takeRequest(1,TimeUnit.SECONDS);assertNotNull(r);assertEquals(path,r.getPath());
                    assertEquals(path.equals(POST_PATH)?"POST":"GET",r.getMethod());assertEquals("Bearer "+FAKE_KEY,r.getHeader("Authorization"));
                }
                RecordedRequest original=images.takeRequest(1,TimeUnit.SECONDS);assertNotNull(original);assertEquals(IMAGE_PATH,original.getPath());
                assertEquals("GET",original.getMethod());assertNull(original.getHeader("Authorization"));assertNull(original.getHeader("x-goog-api-key"));assertNull(original.getHeader("Cookie"));
                long waitMs=ms(readyAt.get()-pendingAt.get()),takeMs=ms(downloadAt.get()-readyAt.get());
                assertTrue("must not poll before the server allows it",waitMs>=waitSeconds*1000L-50);
                assertTrue("ready original should be fetched directly on detection",takeMs>=0&&takeMs<10_000);
                System.out.println("STUDIO_ASYNC_V18 "+new JSONObject().put("serverWaitSeconds",waitSeconds).put("post",1).put("statusGet",2).put("originalGet",1)
                        .put("pendingAfterPostMs",ms(pendingAt.get()-receiptAt.get())).put("betweenStatusGetsMs",waitMs).put("readyToOriginalGetMs",takeMs)
                        .put("readyToCatalogObservedMs",ms(savedAt-readyAt.get())).put("originalBytesMatch",true).put("uiCallbacksAfterSubmit",0).put("cdnReceivedApiKey",false));
            }finally{owner.closeFixture();}
        }
    }
}
