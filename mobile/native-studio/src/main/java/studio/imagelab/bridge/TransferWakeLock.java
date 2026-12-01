package studio.imagelab.bridge;

import android.content.Context;
import android.os.PowerManager;

/** Time-limited CPU lease for a confirmed transfer or a verified, service-attached original-job wait. */
final class TransferWakeLock implements AutoCloseable {
    private static final long MAX_MS=15*60_000L;
    private static final TransferWakeLock UNAVAILABLE=new TransferWakeLock(null);
    private final PowerManager.WakeLock hold;
    private TransferWakeLock(PowerManager.WakeLock hold){this.hold=hold;}

    static TransferWakeLock acquire(Context app,long transferMs){
        if(app==null)return UNAVAILABLE;
        try{
            PowerManager power=app.getSystemService(PowerManager.class);
            if(power==null)return UNAVAILABLE;
            PowerManager.WakeLock lock=power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"ImageLab:ConfirmedTransfer");
            lock.setReferenceCounted(false);
            lock.acquire(Math.min(MAX_MS,Math.max(1,transferMs)));
            return new TransferWakeLock(lock);
        }catch(RuntimeException unavailable){return UNAVAILABLE;}
    }
    @Override public void close(){
        if(hold!=null)try{if(hold.isHeld())hold.release();}catch(RuntimeException unavailable){/* The lease also self-expires. */}
    }
}
