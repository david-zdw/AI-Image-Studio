package studio.imagelab.bridge;

import java.net.InetAddress;
import java.net.Proxy;
import java.util.Base64;
import java.util.Collections;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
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
public class ImageLinkExpiryTest {
    private static final String HOST="expiry-jobs.studio.test", CDN="expiry-cdn.studio.test", KEY="public-offline-fixture-key";
    private static final String STATUS="/check/same", GENERATE="/v1/images/generations";
    private static final byte[] IMAGE=Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kS1cAAAAASUVORK5CYII=");
    private MockWebServer server;
    private HandshakeCertificates clientTLS;
    private InetAddress loopback;
    private String origin,cdn;
    private MediaFiles media;
    private Journal journal;
    private StudioJobs owner;

    @Before public void setup()throws Exception{
        media=new MediaFiles(RuntimeEnvironment.getApplication());
        journal=new Journal(RuntimeEnvironment.getApplication(),media);
        assertTrue(journal.p.edit().clear().commit());
        loopback=InetAddress.getByAddress(new byte[]{127,0,0,1});
        HeldCertificate cert=new HeldCertificate.Builder().commonName("Offline image link expiry")
                .addSubjectAlternativeName(HOST).addSubjectAlternativeName(CDN).build();
        HandshakeCertificates serverTLS=new HandshakeCertificates.Builder().heldCertificate(cert).build();
        clientTLS=new HandshakeCertificates.Builder().addTrustedCertificate(cert.certificate()).build();
        server=new MockWebServer();server.useHttps(serverTLS.sslSocketFactory(),false);server.start(loopback,0);
        origin=origin(HOST);cdn=origin(CDN);owner=newOwner();
    }
    @After public void shutdown()throws Exception{if(owner!=null)owner.closeFixture();if(server!=null)server.shutdown();}
    private String origin(String host){return new HttpUrl.Builder().scheme("https").host(host).port(server.getPort()).build().toString().replaceFirst("/$","");}
    private StudioJobs newOwner(){
        OkHttpClient.Builder client=new OkHttpClient.Builder().proxy(Proxy.NO_PROXY).dns(host->Collections.singletonList(loopback))
                .sslSocketFactory(clientTLS.sslSocketFactory(),clientTLS.trustManager());
        return new StudioJobs(null,media,null,journal,new StudioHttp(media,scope->KEY,journal,client,millis->{}));
    }
    private String submit()throws Exception{
        JSONObject meta=new JSONObject().put("provider","agnes").put("prompt","fixture only");
        JSONObject plan=new JSONObject().put("url",origin+GENERATE).put("provider","agnes").put("auth","bearer")
                .put("credentialOrigin",origin).put("encoding","json").put("body",new JSONObject().put("prompt","fixture only"));
        return owner.submit(plan,meta,null,true).getString("id");
    }
    private static MockResponse link(String url,String remote,String status)throws Exception{
        JSONObject body=new JSONObject().put("data",new JSONArray().put(new JSONObject().put("url",url)));
        if(remote!=null)body.put("job_id",remote);
        if(status!=null)body.put("status_url",status);
        return new MockResponse().setHeader("Content-Type","application/json").setBody(body.toString());
    }
    private static MockResponse raw(){return new MockResponse().setHeader("Content-Type","image/png").setBody(new Buffer().write(IMAGE));}
    private static MockResponse gone(){return new MockResponse().setResponseCode(410);}
    private void request(String method,String path,String authorization)throws Exception{
        RecordedRequest req=server.takeRequest(5,TimeUnit.SECONDS);assertNotNull(req);
        assertEquals(method,req.getMethod());assertEquals(path,req.getPath());assertEquals(authorization,req.getHeader("Authorization"));
    }
    private void idle()throws Exception{
        long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(15);
        while(owner.hasWork()&&System.nanoTime()<until)Thread.sleep(20);
        assertFalse("worker did not finish",owner.hasWork());
    }
    private void count(int expected)throws Exception{assertNull(server.takeRequest(120,TimeUnit.MILLISECONDS));assertEquals(expected,server.getRequestCount());}

    @Test public void expiryRefreshesSameReceiptInBackgroundWithoutDuplicateClaimOrCdnKey()throws Exception{
        MockResponse first=link(cdn+"/redirect.png?sign=old","same-job",STATUS);
        MockResponse refreshed=link(cdn+"/new.png?sign=fresh","same-job",null);
        CountDownLatch release=new CountDownLatch(1);
        server.setDispatcher(new Dispatcher(){@Override public MockResponse dispatch(RecordedRequest request)throws InterruptedException{
            switch(request.getPath()){
            case GENERATE:return first;
            case "/redirect.png?sign=old":return new MockResponse().setResponseCode(302).addHeader("Location",origin+"/old.png?sign=old");
            case "/old.png?sign=old":return new MockResponse().setResponseCode(403).setBody("<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>");
            case STATUS:release.await(10,TimeUnit.SECONDS);return refreshed;
            case "/new.png?sign=fresh":return raw();
            default:return new MockResponse().setResponseCode(404);
            }
        }});
        String id=submit();
        try{
            request("POST",GENERATE,"Bearer "+KEY);
            request("GET","/redirect.png?sign=old",null);
            request("GET","/old.png?sign=old",null); // No key is added back after a cross-origin redirect.
            request("GET",STATUS,"Bearer "+KEY);
            JSONObject row=journal.job(id);assertEquals(JobLedger.REMOTE,row.getString("phase"));
            assertFalse(row.has("url"));assertTrue(row.getString("expiredUrlHash").matches("[a-f0-9]{64}"));
            assertEquals(id,owner.retrieve(id,false).getString("id"));
            assertTrue(owner.retrieve(id,false).getBoolean("active"));count(4);
        }finally{release.countDown();}
        request("GET","/new.png?sign=fresh",null);idle();count(5);
        assertNotNull(journal.artwork(id));assertNull(journal.job(id));
        assertEquals("ready",owner.retrieve(id,false).getString("phase"));count(5);
    }

    @Test public void rejectsRepeatedAndWrongJobLinkWithoutDownloadingOrReposting()throws Exception{
        for(boolean wrong:new boolean[]{false,true}){
            String expired=origin+"/expired.png";
            server.enqueue(link(expired,"same-job",STATUS));server.enqueue(gone());
            server.enqueue(link(wrong?origin+"/other.png":expired,wrong?"other-job":"same-job",null));
            String id=submit();request("POST",GENERATE,"Bearer "+KEY);request("GET","/expired.png","Bearer "+KEY);
            request("GET",STATUS,"Bearer "+KEY);idle();
            assertEquals(JobLedger.REMOTE,journal.job(id).getString("phase"));assertTrue(journal.job(id).getBoolean("autoBlocked"));
            assertNull(journal.artwork(id));
        }
        count(6);
    }

    @Test public void explicitJsonExpiryDoesNotPermitHttpReplacement()throws Exception{
        server.enqueue(link(origin+"/old.png","same-job",STATUS));
        server.enqueue(new MockResponse().setResponseCode(403).setBody("{\"error\":{\"code\":\"signed_url_expired\"}}"));
        server.enqueue(link("http://"+CDN+"/image.png","same-job",null));
        String id=submit();request("POST",GENERATE,"Bearer "+KEY);request("GET","/old.png","Bearer "+KEY);
        request("GET",STATUS,"Bearer "+KEY);idle();count(3);
        assertEquals(JobLedger.REMOTE,journal.job(id).getString("phase"));assertNull(journal.artwork(id));
    }

    @Test public void secondExpiredLinkStopsAutomaticRefreshInSameClaim()throws Exception{
        server.enqueue(link(origin+"/old.png","same-job",STATUS));server.enqueue(gone());
        server.enqueue(link(origin+"/new.png","same-job",null));server.enqueue(gone());
        String id=submit();request("POST",GENERATE,"Bearer "+KEY);request("GET","/old.png","Bearer "+KEY);
        request("GET",STATUS,"Bearer "+KEY);request("GET","/new.png","Bearer "+KEY);idle();count(4);
        JSONObject row=journal.job(id);assertEquals(JobLedger.REMOTE,row.getString("phase"));
        assertTrue(row.getBoolean("autoBlocked"));assertTrue(JobLedger.retrievable(row));assertNull(journal.artwork(id));
    }

    @Test public void refusesUnsafeOrMissingStatusAndOrdinaryPermissionOrMissingPath()throws Exception{
        int[] codes={410,410,410,401,403,404};
        String[] replies={"","","","{\"error\":{\"code\":\"ExpiredToken\"}}","{\"message\":\"Access denied\"}","not found"};
        for(int i=0;i<codes.length;i++){
            String status=STATUS+"/"+i,image="/image-"+i+".png",remote="receipt-"+i;
            String address=i==0?null:i==1?cdn+status:i==2?"http://"+HOST+status:status;
            server.enqueue(link(origin+image,remote,address));
            server.enqueue(new MockResponse().setResponseCode(codes[i]).setBody(replies[i]));
            String id=submit();request("POST",GENERATE,"Bearer "+KEY);request("GET",image,"Bearer "+KEY);idle();
            JSONObject row=journal.job(id);assertEquals(JobLedger.DOWNLOADING,row.getString("phase"));
            assertEquals(remote,row.getString("remoteId"));assertEquals(origin+image,row.getString("url"));
            assertEquals(i>=3,JobLedger.hasStatusUrl(row));assertTrue(row.getBoolean("autoBlocked"));
            assertFalse(row.has("expiredUrlHash"));assertNull(journal.artwork(id));count((i+1)*2);
        }
    }

    @Test public void coldOwnerResumesDurableRefreshAndDoesNotPostOrRedownloadOldLink()throws Exception{
        String id=UUID.randomUUID().toString();
        JSONObject row=new JSONObject().put("id",id).put("phase",JobLedger.REMOTE).put("provider","agnes")
                .put("auth","bearer").put("origin",origin).put("remoteId","same-job").put("statusUrl",origin+STATUS)
                .put("expiredUrlHash",ImageLinkExpiry.fingerprint(origin+"/old.png"))
                .put("meta",new JSONObject().put("prompt","cold fixture"));
        assertTrue(journal.p.edit().putString(JobLedger.KEY,new JSONArray().put(row).toString()).commit());
        server.enqueue(link(cdn+"/fresh.png","same-job",null));server.enqueue(raw());
        owner.closeFixture();owner=newOwner();owner.foreground();owner.foreground();
        request("GET",STATUS,"Bearer "+KEY);request("GET","/fresh.png",null);idle();count(2);
        assertNotNull(journal.artwork(id));assertNull(journal.job(id));
    }
}
