package studio.imagelab.bridge;

import android.content.Context;
import java.net.InetAddress;
import java.net.Proxy;
import java.util.Base64;
import java.util.Collections;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import okhttp3.tls.HandshakeCertificates;
import okhttp3.tls.HeldCertificate;
import okio.Buffer;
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
public class StudioLongRunTest {
    private static final String HOST="longrun.studio.test", KEY="public-offline-fixture-key";
    private static final String PNG="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kS1cAAAAASUVORK5CYII=";
    private Context context;
    private MediaFiles media;
    private Journal journal;
    private StudioJobs jobs;
    private MockWebServer server;
    private String origin;
    private final AtomicInteger shortWaits=new AtomicInteger();

    @Before public void setup()throws Exception{
        context=RuntimeEnvironment.getApplication();media=new MediaFiles(context);journal=new Journal(context,media);
        assertTrue(journal.p.edit().clear().commit());
        InetAddress loopback=InetAddress.getByAddress(new byte[]{127,0,0,1});
        HeldCertificate cert=new HeldCertificate.Builder().addSubjectAlternativeName(HOST).build();
        HandshakeCertificates serverTLS=new HandshakeCertificates.Builder().heldCertificate(cert).build();
        HandshakeCertificates clientTLS=new HandshakeCertificates.Builder().addTrustedCertificate(cert.certificate()).build();
        server=new MockWebServer();server.useHttps(serverTLS.sslSocketFactory(),false);server.start(loopback,0);
        origin=new HttpUrl.Builder().scheme("https").host(HOST).port(server.getPort()).build().toString().replaceFirst("/$","");
        OkHttpClient.Builder ok=new OkHttpClient.Builder().proxy(Proxy.NO_PROXY).dns(host->Collections.singletonList(loopback))
                .sslSocketFactory(clientTLS.sslSocketFactory(),clientTLS.trustManager());
        jobs=new StudioJobs(null,media,null,journal,new StudioHttp(media,scope->KEY,journal,ok,delay->shortWaits.incrementAndGet()),
                30_000L,120_000L,15*60_000L);
    }
    @After public void shutdown()throws Exception{if(jobs!=null)jobs.closeFixture();if(server!=null)server.shutdown();}
    private String submit(String provider)throws Exception{
        String prompt="approved offline fixture";
        JSONObject plan=new JSONObject().put("url",origin+"/v1/images/generations").put("provider",provider).put("auth","bearer")
                .put("credentialOrigin",origin).put("encoding","json").put("body",new JSONObject().put("prompt",prompt));
        return jobs.submit(plan,new JSONObject().put("prompt",prompt).put("provider",provider),null,true).getString("id");
    }
    private static MockResponse json(int code,String body){return new MockResponse().setResponseCode(code).setHeader("Content-Type","application/json").setBody(body);}
    private RecordedRequest take(String method,String path)throws Exception{
        RecordedRequest request=server.takeRequest(5,TimeUnit.SECONDS);assertNotNull(request);
        assertEquals(method,request.getMethod());assertEquals(path,request.getPath());return request;
    }
    private interface Check {boolean ok()throws Exception;}
    private static void eventually(Check test)throws Exception{
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(10);
        while(System.nanoTime()<until){if(test.ok())return;Thread.sleep(20);}
        assertTrue("expected durable job state",test.ok());
    }
    private void finished(String id)throws Exception{
        eventually(()->journal.artwork(id)!=null);
        assertNull(journal.job(id));
        assertNotNull(journal.artwork(id).getJSONObject("media"));
    }

    @Test public void customTaskIgnoresPreviewsAndDownloadsOriginalWithoutRepost()throws Exception{
        server.enqueue(json(202,"{\"task_id\":\"orig\",\"data\":[{\"url\":\""+origin+"/preview-on-post\"}]}")
                .setHeader("Location","/tasks/orig"));
        server.enqueue(json(202,"{\"task_id\":\"orig\",\"status\":\"running\",\"data\":[{\"b64_json\":\""+PNG+"\"}]}"));
        server.enqueue(json(200,"{\"task_id\":\"orig\",\"status\":\"completed\",\"data\":[{\"url\":\""+origin+"/original.png\"}]}"));
        server.enqueue(new MockResponse().setHeader("Content-Type","image/png").setBody(new Buffer().write(Base64.getDecoder().decode(PNG))));
        String id=submit("openai-compatible");
        assertEquals("respond-async",take("POST","/v1/images/generations").getHeader("Prefer"));
        assertEquals("Bearer "+KEY,take("GET","/tasks/orig").getHeader("Authorization"));
        take("GET","/tasks/orig");take("GET","/original.png");
        finished(id);assertEquals(1,shortWaits.get());assertEquals(4,server.getRequestCount());
    }

    @Test public void http200InProgressPreviewNeverBecomesTheOriginal()throws Exception{
        // Some compatible gateways use HTTP 200 for all phases, including a nonfinal preview.
        server.enqueue(json(200,"{\"task_id\":\"orig\",\"status_url\":\"/tasks/orig\",\"status\":\"in_queue\",\"image_url\":\""+origin+"/early.png\"}"));
        server.enqueue(json(200,"{\"task_id\":\"orig\",\"status\":\"in_progress\",\"data\":[{\"b64_json\":\""+PNG+"\"}]}"));
        server.enqueue(json(200,"{\"task_id\":\"orig\",\"status\":\"completed\",\"image_url\":\""+origin+"/final.png\"}"));
        server.enqueue(new MockResponse().setHeader("Content-Type","image/png").setBody(new Buffer().write(Base64.getDecoder().decode(PNG))));
        String id=submit("openai-compatible");take("POST","/v1/images/generations");
        take("GET","/tasks/orig");take("GET","/tasks/orig");take("GET","/final.png");
        finished(id);assertEquals(1,shortWaits.get());assertEquals(4,server.getRequestCount());
    }

    @Test public void sync200IgnoresPreferenceAndCommitsInlineResult()throws Exception{
        String inline="{\"data\":[{\"b64_json\":\""+PNG+"\"}]}";
        server.enqueue(json(200,inline));
        String custom=submit("openai-compatible");
        assertEquals("respond-async",take("POST","/v1/images/generations").getHeader("Prefer"));finished(custom);
        server.enqueue(json(200,inline));
        String official=submit("agnes");
        assertNull(take("POST","/v1/images/generations").getHeader("Prefer"));finished(official);
        assertEquals(2,server.getRequestCount());assertEquals(0,shortWaits.get());
    }

    @Test public void trustedRetryAfterIsPersistedWithoutSleeping()throws Exception{
        server.enqueue(json(202,"{\"job_id\":\"original-long\",\"status_url\":\"/tasks/original-long\"}").setHeader("Retry-After","125"));
        long start=System.currentTimeMillis();
        String id=submit("openai-compatible");take("POST","/v1/images/generations");
        eventually(()->{JSONObject row=journal.job(id);return row!=null&&row.optLong(ReadRetry.TRUSTED_POLL_NOT_BEFORE)>0;});
        JSONObject saved=new Journal(context,media).job(id);
        assertEquals("original-long",saved.getString("remoteId"));
        assertEquals(origin+"/tasks/original-long",saved.getString("statusUrl"));
        assertTrue(saved.getLong("confirmedAt")>=start);
        long until=saved.getLong("retryNotBefore");assertTrue(until>=start+125_000L);
        assertEquals(until,saved.getLong(ReadRetry.TRUSTED_POLL_NOT_BEFORE));
        assertEquals(until,saved.getLong(ReadRetry.LONG_RETRY_NOT_BEFORE));
        assertNull(server.takeRequest(250,TimeUnit.MILLISECONDS));assertNull(journal.artwork(id));assertEquals(0,shortWaits.get());
    }
}
