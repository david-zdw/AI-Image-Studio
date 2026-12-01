package studio.imagelab.bridge;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Keeps user-started work foreground; a system restart may resume durable read-only work. */
public final class StudioWorkService extends Service {
    private static final String CHANNEL="studio_active_image_jobs_v1";
    private static final int NOTIFICATION=6150;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ExecutorService bootstrap=Executors.newSingleThreadExecutor();
    private StudioJobs jobs;
    private int lastStart;
    private boolean bootstrapping;
    private final Runnable stopIfIdle=()->{
        if(bootstrapping)return;
        if(jobs==null)stopIdle();else jobs.stopIfIdle(this);
    };
    boolean stopIdle(){
        // A newer onStartCommand must still acknowledge startForegroundService.
        if(!stopSelfResult(lastStart))return false;
        stopForeground(STOP_FOREGROUND_REMOVE);return true;
    }
    static boolean start(Context app){
        Intent intent=new Intent(app,StudioWorkService.class);
        try{return (Build.VERSION.SDK_INT>=26?app.startForegroundService(intent):app.startService(intent))!=null;}
        catch(RuntimeException restricted){return false;/* Keep process work; permit the next foreground retry. */}
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        lastStart=startId;
        try{startForeground(NOTIFICATION,notification());}
        catch(RuntimeException restricted){stopSelfResult(startId);return START_NOT_STICKY;}
        if(jobs==null){
            // A null Intent after OS recreation does not carry permission to generate again.
            StudioJobs owner=StudioJobs.get(getApplicationContext());jobs=owner;owner.attach(this);
            bootstrapping=true;
            bootstrap.execute(()->{
                try{owner.recoverInService(this);}catch(Exception unavailable){/* Retry on the next foreground open. */}
                finally{main.post(()->{bootstrapping=false;if(jobs==owner)workChanged();});}
            });
        }
        workChanged();
        return START_STICKY;
    }
    void workChanged(){main.removeCallbacks(stopIfIdle);main.postDelayed(stopIfIdle,800);}
    private Notification notification(){
        Notification.Builder b;
        if(Build.VERSION.SDK_INT>=26){
            NotificationChannel channel=new NotificationChannel(CHANNEL,"生成与保存作品",NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(channel);
            b=new Notification.Builder(this,CHANNEL);
        }else b=new Notification.Builder(this).setPriority(Notification.PRIORITY_LOW);
        Intent open=getPackageManager().getLaunchIntentForPackage(getPackageName());
        if(open!=null)b.setContentIntent(PendingIntent.getActivity(this,0,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT));
        return b.setSmallIcon(android.R.drawable.stat_sys_upload).setContentTitle("正在处理作品")
                .setContentText("长任务可在后台继续；出图后自动保存到工作台。")
                .setOngoing(true).setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PRIVATE).build();
    }
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public void onTimeout(int startId,int fgsType){
        // Respect Android's dataSync quota; no automatic restart while it disallows promotion.
        stopSelf();
    }
    @Override public void onDestroy(){
        main.removeCallbacks(stopIfIdle);bootstrap.shutdown();
        if(jobs!=null)jobs.detach(this);jobs=null;super.onDestroy();
    }
}
