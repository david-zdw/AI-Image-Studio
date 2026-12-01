package studio.imagelab.bridge;

import java.io.IOException;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.UnknownHostException;
import java.util.Collections;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import okhttp3.Call;
import okhttp3.Connection;
import okhttp3.EventListener;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import okhttp3.tls.HandshakeCertificates;
import okhttp3.tls.HeldCertificate;
import okio.BufferedSink;
import org.junit.Test;
import static org.junit.Assert.*;

public class GenerationTransportTest {
    private static final long BUDGET=900_000L;
    private static final String HOST="generation-transport.studio.test";
    private static InetAddress loopback()throws UnknownHostException{
        return InetAddress.getByAddress(new byte[]{127,0,0,1});
    }
    private static OkHttpClient.Builder offlineClient(){
        return new OkHttpClient.Builder().proxy(Proxy.NO_PROXY).dns(host->{
            if(!HOST.equals(host))throw new UnknownHostException(host);
            return Collections.singletonList(loopback());
        });
    }
    private static HttpUrl url(MockWebServer server,boolean tls,String path){
        return new HttpUrl.Builder().scheme(tls?"https":"http").host(HOST)
                .port(server.getPort()).encodedPath(path).build();
    }
    private static Request post(MockWebServer server,boolean tls){
        RequestBody once=new RequestBody(){
            @Override public boolean isOneShot(){return true;}
            @Override public MediaType contentType(){return MediaType.parse("application/json");}
            @Override public void writeTo(BufferedSink sink)throws IOException{sink.writeUtf8("{\"prompt\":\"fixture\"}");}
        };
        return new Request.Builder().url(url(server,tls,"/generate")).post(once).build();
    }

    @Test public void http2PingsDuringOneShotAndReleasesConnection()throws Exception{
        HeldCertificate cert=new HeldCertificate.Builder().addSubjectAlternativeName(HOST).build();
        HandshakeCertificates serverTLS=new HandshakeCertificates.Builder().heldCertificate(cert).build();
        HandshakeCertificates clientTLS=new HandshakeCertificates.Builder().addTrustedCertificate(cert.certificate()).build();
        Logger frames=Logger.getLogger("okhttp3.internal.http2.Http2");
        CountDownLatch nonAckPing=new CountDownLatch(1);
        Handler listener=new Handler(){
            @Override public void publish(LogRecord r){
                String line=r.getMessage().trim();
                // The server doesn't originate PINGs. Observe its inbound frame,
                // and exclude PING ACKs, which are logged with an ACK suffix.
                if(line.startsWith("<<")&&line.endsWith("PING"))nonAckPing.countDown();
            }
            @Override public void flush(){}
            @Override public void close(){}
        };
        Level original=frames.getLevel();frames.setLevel(Level.FINE);frames.addHandler(listener);
        try(MockWebServer server=new MockWebServer()){
            server.useHttps(serverTLS.sslSocketFactory(),false);server.start(loopback(),0);
            server.setDispatcher(new Dispatcher(){
                @Override public MockResponse dispatch(RecordedRequest request)throws InterruptedException{
                    return new MockResponse().setBody(nonAckPing.await(5,TimeUnit.SECONDS)?"ping seen":"no ping");
                }
            });
            OkHttpClient ordinary=offlineClient()
                    .sslSocketFactory(clientTLS.sslSocketFactory(),clientTLS.trustManager()).build();
            GenerationTransport production=new GenerationTransport(ordinary,BUDGET);
            assertEquals(30_000,production.client().pingIntervalMillis());
            OkHttpClient generation=new GenerationTransport(ordinary,BUDGET,500).client();
            assertEquals(500,generation.pingIntervalMillis());
            assertEquals(BUDGET,generation.readTimeoutMillis());assertEquals(BUDGET,generation.callTimeoutMillis());
            assertNotSame(ordinary.connectionPool(),generation.connectionPool());
            assertEquals(0,ordinary.pingIntervalMillis());
            try(Response r=generation.newCall(post(server,true)).execute()){
                assertEquals(Protocol.HTTP_2,r.protocol());assertEquals("ping seen",r.body().string());
            }
            assertEquals(0,generation.connectionPool().connectionCount());
            assertEquals("POST",server.takeRequest(2,TimeUnit.SECONDS).getMethod());
            assertEquals(1,server.getRequestCount());
        }finally{frames.removeHandler(listener);frames.setLevel(original);}
    }

    @Test public void http11UsesTcpKeepAliveWithoutExtraRequests()throws Exception{
        AtomicBoolean keepAlive=new AtomicBoolean();
        OkHttpClient ordinary=offlineClient()
                .protocols(Collections.singletonList(Protocol.HTTP_1_1)).eventListener(new EventListener(){
                    @Override public void connectionAcquired(Call call,Connection connection){
                        try{keepAlive.set(connection.socket().getKeepAlive());}
                        catch(IOException failure){throw new AssertionError(failure);}
                    }
                }).build();
        try(MockWebServer server=new MockWebServer()){
            server.start(loopback(),0);
            server.enqueue(new MockResponse().setResponseCode(408).setHeader("Retry-After","0").setBody("timeout"));
            GenerationTransport transport=new GenerationTransport(ordinary,BUDGET,100);
            try(Response r=transport.newCall(post(server,false)).execute()){
                assertEquals(Protocol.HTTP_1_1,r.protocol());assertEquals(408,r.code());assertEquals("timeout",r.body().string());
            }
            assertTrue(keepAlive.get());
            assertEquals("POST",server.takeRequest(2,TimeUnit.SECONDS).getMethod());
            assertNull(server.takeRequest(200,TimeUnit.MILLISECONDS));
            assertEquals(1,server.getRequestCount());
            assertThrows(IllegalArgumentException.class,()->transport.newCall(new Request.Builder().url(url(server,false,"/")).build()));
        }
    }
}
