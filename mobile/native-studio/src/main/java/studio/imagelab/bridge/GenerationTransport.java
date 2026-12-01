package studio.imagelab.bridge;

import java.io.IOException;
import java.net.InetAddress;
import java.net.Socket;
import java.net.SocketException;
import java.util.concurrent.TimeUnit;
import javax.net.SocketFactory;
import okhttp3.Call;
import okhttp3.ConnectionPool;
import okhttp3.OkHttpClient;
import okhttp3.Request;

/** Transport-only liveness for a single confirmed generation, never a second HTTP request. */
final class GenerationTransport {
    static final long PING_INTERVAL_MS=30_000L;
    private final OkHttpClient base;
    private final SocketFactory sockets;
    private final long budgetMillis,pingMillis;

    GenerationTransport(OkHttpClient base,long budgetMillis){this(base,budgetMillis,PING_INTERVAL_MS);}
    GenerationTransport(OkHttpClient base,long budgetMillis,long pingMillis){
        this.base=base;
        this.sockets=new KeepAliveSockets(base.socketFactory());
        this.budgetMillis=budgetMillis;
        this.pingMillis=pingMillis;
    }
    OkHttpClient client(){
        // HTTP/2 PING is connection-wide in OkHttp. Give each POST its own pool and
        // close on return to idle so no ping can linger or affect ordinary GETs.
        return base.newBuilder().connectionPool(new ConnectionPool(0,1,TimeUnit.SECONDS))
                .socketFactory(sockets).pingInterval(pingMillis,TimeUnit.MILLISECONDS)
                .readTimeout(budgetMillis,TimeUnit.MILLISECONDS).callTimeout(budgetMillis,TimeUnit.MILLISECONDS)
                .retryOnConnectionFailure(false).followRedirects(false).followSslRedirects(false).build();
    }
    Call newCall(Request request){
        if(!"POST".equals(request.method())||request.body()==null||!request.body().isOneShot())
            throw new IllegalArgumentException("Generation transport requires a one-shot POST");
        return client().newCall(request);
    }

    private static final class KeepAliveSockets extends SocketFactory {
        private final SocketFactory delegate;
        KeepAliveSockets(SocketFactory delegate){this.delegate=delegate;}
        private static Socket enable(Socket socket){
            // Also works under TLS: this is the underlying TCP socket, not an HTTP
            // message. Timer cadence is controlled by the OS; proxies need not honor it.
            try{socket.setKeepAlive(true);}catch(SocketException ignored){/* optional on this network */}
            return socket;
        }
        @Override public Socket createSocket()throws IOException{return enable(delegate.createSocket());}
        @Override public Socket createSocket(String h,int p)throws IOException{return enable(delegate.createSocket(h,p));}
        @Override public Socket createSocket(String h,int p,InetAddress local,int lp)throws IOException{return enable(delegate.createSocket(h,p,local,lp));}
        @Override public Socket createSocket(InetAddress h,int p)throws IOException{return enable(delegate.createSocket(h,p));}
        @Override public Socket createSocket(InetAddress h,int p,InetAddress local,int lp)throws IOException{return enable(delegate.createSocket(h,p,local,lp));}
    }
}
