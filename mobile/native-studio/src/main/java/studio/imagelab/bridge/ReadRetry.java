package studio.imagelab.bridge;

import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.net.ProtocolException;
import java.text.ParsePosition;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ThreadLocalRandom;
import javax.net.ssl.SSLException;

/** Bounded retry classification for explicitly read-only job requests, never a POST. */
final class ReadRetry {
    private static final int MAX_FAILURES=7;
    private static final long MAX_DELAY_MS=30_000L;
    @FunctionalInterface interface Pause {void sleep(long millis)throws InterruptedException;}
    static final class Temporary extends IOException {
        final long retryAfter;
        Temporary(long retryAfter,IOException cause){super(cause);this.retryAfter=retryAfter;}
    }
    /** Ends a retry window without invalidating the saved receipt. */
    static final class Deferred extends IOException {
        Deferred(String message){super(message);}
    }
    static boolean transientStatus(int code){
        return code==408||code==425||code==429||code==500||code==502||code==503||code==504;
    }
    static IOException transport(IOException error){
        // Certificate / TLS failures and malformed HTTP are not ordinary short disconnects.
        if(error instanceof SSLException||Thread.currentThread().isInterrupted())return error;
        if(error instanceof ProtocolException&&(error.getMessage()==null||!error.getMessage().startsWith("unexpected end of stream")))return error;
        return new Temporary(0,error);
    }
    static InputStream responseStream(InputStream source){
        return new FilterInputStream(source){
            @Override public int read()throws IOException{try{return super.read();}catch(IOException e){throw transport(e);}}
            @Override public int read(byte[] b,int start,int length)throws IOException{try{return super.read(b,start,length);}catch(IOException e){throw transport(e);}}
        };
    }
    static long retryAfter(String header,long now){
        if(header==null)return 0;
        header=header.trim();
        if(header.length()>64)return 0;
        if(header.matches("[0-9]+")){
            try{return Math.multiplyExact(Long.parseLong(header),1000L);}catch(ArithmeticException|NumberFormatException huge){return Long.MAX_VALUE;}
        }
        SimpleDateFormat dateFormat=new SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss zzz",Locale.US);
        dateFormat.setLenient(false);
        ParsePosition parsed=new ParsePosition(0);Date date=dateFormat.parse(header,parsed);
        return date!=null&&parsed.getIndex()==header.length()?Math.max(0,date.getTime()-now):0;
    }
    static long transientDelay(int failures){
        long base=Math.min(MAX_DELAY_MS,1000L<<(failures-1));
        return Math.min(MAX_DELAY_MS,base+ThreadLocalRandom.current().nextLong(base/5+1));
    }
    static void waitTemporary(Pause pause,Temporary retry,int failures,long remaining,String message)throws IOException{
        if(failures>=MAX_FAILURES)throw new Deferred(message);
        waitBeforeNext(pause,Math.max(transientDelay(failures),retry.retryAfter),remaining,message);
    }
    static void waitBeforeNext(Pause pause,long delay,long remaining,String message)throws IOException{
        if(delay>=remaining)throw new Deferred(message);
        try{pause.sleep(delay);}catch(InterruptedException interrupted){
            Thread.currentThread().interrupt();throw new InterruptedIOException("只读取回已中断");
        }
    }
    private ReadRetry(){}
}
