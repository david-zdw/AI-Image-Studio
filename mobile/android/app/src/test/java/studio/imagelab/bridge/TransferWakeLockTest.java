package studio.imagelab.bridge;

import android.content.Context;
import android.content.ContextWrapper;
import android.os.PowerManager;
import java.time.Duration;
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
@LooperMode(LooperMode.Mode.PAUSED)
public class TransferWakeLockTest {
    private Context app;

    @Before public void setup(){
        app=RuntimeEnvironment.getApplication();
        ShadowPowerManager.clearWakeLocks();
    }

    @Test public void runawayTransferLeaseExpiresAtHardCapWithoutClose(){
        long cap=15*60_000L;
        try(TransferWakeLock lease=TransferWakeLock.acquire(app,Long.MAX_VALUE)){
            PowerManager.WakeLock lock=ShadowPowerManager.getLatestWakeLock();
            assertNotNull(lock);
            assertTrue(lock.isHeld());
            ShadowSystemClock.advanceBy(Duration.ofMillis(cap-1));
            assertTrue(lock.isHeld());
            ShadowSystemClock.advanceBy(Duration.ofMillis(2));
            assertFalse(lock.isHeld());
        }
    }

    @Test public void shorterLeaseHonorsTheTransferBudget(){
        long budget=45_000L;
        try(TransferWakeLock lease=TransferWakeLock.acquire(app,budget)){
            PowerManager.WakeLock lock=ShadowPowerManager.getLatestWakeLock();
            assertNotNull(lock);
            ShadowSystemClock.advanceBy(Duration.ofMillis(budget-1));
            assertTrue(lock.isHeld());
            ShadowSystemClock.advanceBy(Duration.ofMillis(2));
            assertFalse(lock.isHeld());
        }
    }

    @Test public void closeReleasesImmediatelyAndToleratesAnotherClose(){
        try(TransferWakeLock lease=TransferWakeLock.acquire(app,45_000L)){
            PowerManager.WakeLock lock=ShadowPowerManager.getLatestWakeLock();
            assertNotNull(lock);
            assertTrue(lock.isHeld());
            lease.close();
            assertFalse(lock.isHeld());
            lease.close();
            assertFalse(lock.isHeld());
        }
    }

    @Test public void deniedOrMissingPowerServiceDoesNotAbortTheTransfer(){
        Context denied=new ContextWrapper(app){
            @Override public Object getSystemService(String name){
                if(Context.POWER_SERVICE.equals(name))throw new SecurityException("test: power service denied");
                return super.getSystemService(name);
            }
        };
        Context missing=new ContextWrapper(app){
            @Override public Object getSystemService(String name){
                return Context.POWER_SERVICE.equals(name)?null:super.getSystemService(name);
            }
        };
        for(Context unavailable:new Context[]{denied,missing,null}){
            try(TransferWakeLock lease=TransferWakeLock.acquire(unavailable,45_000L)){
                assertNotNull(lease);
                assertNull(ShadowPowerManager.getLatestWakeLock());
            }
        }
    }
}
