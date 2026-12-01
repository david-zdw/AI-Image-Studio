package studio.imagelab.bridge;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import androidx.core.content.FileProvider;
import com.facebook.react.bridge.*;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import com.facebook.react.common.LifecycleState;

public final class StudioModule extends ReactContextBaseJavaModule {
    static final int PICK=14321, SAVE=14322;
    final ReactApplicationContext ctx;final MediaFiles media;final KeyVault keys;final Journal journal;final StudioHttp net;
    final ExecutorService worker=Executors.newFixedThreadPool(3), store=Executors.newSingleThreadExecutor();
    final StudioJobs jobs;
    private Promise picker, exporter;private File exporting;
    interface Action { Object run()throws Exception; }
    private final LifecycleEventListener lifecycle=new LifecycleEventListener(){
        @Override public void onHostResume(){
            try{store.execute(()->{
                if(visible())try{jobs.foreground();}catch(Exception unavailable){/* Bridge state can retry initialization. */}
            });}catch(java.util.concurrent.RejectedExecutionException invalidated){/* Host has detached. */}
        }
        @Override public void onHostPause(){} // The Activity does not own network work.
        @Override public void onHostDestroy(){}
    };
    StudioModule(ReactApplicationContext c){super(c);ctx=c;jobs=StudioJobs.get(c);media=jobs.media;keys=jobs.keys;journal=jobs.journal;net=jobs.net;c.addActivityEventListener(listener);c.addLifecycleEventListener(lifecycle);}
    @Override public String getName(){return "Studio";}
    static void fail(Promise p,Exception e){String m=e.getMessage();if(e instanceof java.io.InterruptedIOException)m="等待超时或连接中断；请勿自动重新生成。";else if(m==null||m.length()>250||m.contains("://")||m.contains("/data/")||m.contains("[Source:")||e instanceof com.fasterxml.jackson.core.JsonProcessingException||e instanceof JSONException)m="无法读取服务商或本机返回的数据，请检查格式。";else if(!m.matches("(?s).*[\u3400-\u9fff].*"))m="网络或本机文件不可用。请检查网络、剩余空间和配置。";p.reject("studio",m);}
    void run(ExecutorService executor,Promise p,Action fn){executor.execute(()->{try{Object v=fn.run();p.resolve(v instanceof JSONObject||v instanceof JSONArray?v.toString():v);}catch(Exception e){fail(p,e);}catch(OutOfMemoryError e){p.reject("memory","手机可用内存不足，请缩小图片后再试。");}});}
    private boolean visible(){return ctx.getLifecycleState()==LifecycleState.RESUMED;}
    @ReactMethod public void state(Promise p){run(store,p,()->jobs.state(visible()));}
    @ReactMethod public void saveSettings(String value,Promise p){run(store,p,()->{keys.saveSettings(value);return true;});}
    @ReactMethod public void saveConnection(String provider,String settings,String value,String confirmedOrigin,Promise p){
        run(store,p,()->{try{keys.saveConnection(provider,settings,value,confirmedOrigin);}catch(Exception e){throw new IOException("未能保存连接；旧设置和密钥保持不变，请检查输入或本机存储后重试");}return true;});
    }
    @ReactMethod public void saveDraft(String value,Promise p){run(store,p,()->{journal.saveDraft(value);return true;});}
    @ReactMethod public void loadDraft(Promise p){run(store,p,journal::loadDraft);}
    @ReactMethod public void keyStatus(String provider,String url,Promise p){run(store,p,()->keys.has(Gateway.scope(provider,url)));}
    @ReactMethod public void saveKey(String provider,String url,String value,Promise p){run(store,p,()->{keys.put(Gateway.scope(provider,url),value);return true;});}
    @ReactMethod public void models(String raw,Promise p){run(worker,p,()->net.models(new JSONObject(raw)));}
    private JSONObject submit(String raw,String meta,String ticket)throws Exception{
        if(raw==null||meta==null||raw.length()>150000||meta.length()>120000)throw new IllegalArgumentException("提示词或参数过长");
        return jobs.submit(new JSONObject(raw),new JSONObject(meta),ticket,visible());
    }
    @ReactMethod public void generate(String raw,String meta,Promise p){run(store,p,()->submit(raw,meta,null));}
    @ReactMethod public void loadWaiting(Promise p){run(store,p,()->{jobs.ready();return journal.waiting.load();});}
    @ReactMethod public void submitConfirmed(String snapshotJSON,Promise p){
        final boolean atTap=visible(); // capture before the serial disk queue, not after I/O
        jobs.beginConfirmation(atTap);
        try{run(store,p,()->{try{return jobs.submitConfirmed(snapshotJSON,atTap);}finally{jobs.endConfirmation();}});}
        catch(java.util.concurrent.RejectedExecutionException closed){jobs.endConfirmation();fail(p,closed);}
    }
    @ReactMethod public void cancelWaiting(String ticket,Promise p){run(store,p,()->{jobs.ready();return journal.waiting.cancel(ticket);});}
    @ReactMethod public void generateQueued(String raw,String meta,String ticket,Promise p){run(store,p,()->{
        if(!JobLedger.validId(ticket))throw new IllegalArgumentException("无效的等候任务编号");
        return submit(raw,meta,ticket);
    });}
    @ReactMethod public void retrieveJob(String id,Promise p){run(store,p,()->jobs.retrieve(id,visible()));}
    @ReactMethod public void forgetJob(String id,Promise p){run(store,p,()->jobs.forget(id));}
    @ReactMethod public void retrieve(Promise p){run(store,p,()->jobs.retrieveFirst(visible()));}
    @ReactMethod public void forgetPending(Promise p){run(store,p,jobs::forgetFirst);}
    @ReactMethod public void remove(String id,Promise p){run(store,p,()->{journal.remove(id);return true;});}
    @ReactMethod public void removeWorks(String raw,Promise p){run(store,p,()->{
        if(raw==null||raw.length()>4096)throw new IllegalArgumentException("所选作品编号无效");
        return journal.removeWorks(new JSONArray(raw));
    });}
    @ReactMethod public void sample(Promise p){run(worker,p,()->{int drawable=ctx.getResources().getIdentifier("assets_ridge","drawable",ctx.getPackageName());if(drawable==0)throw new IOException("安装包未含示例图片，请从相册选择");try(InputStream in=ctx.getResources().openRawResource(drawable)){return media.importStream(in);}});}
    @ReactMethod public void annotate(String id,String raw,Promise p){run(worker,p,()->media.annotated(id,new JSONArray(raw)));}
    // The platform respects the view and user's touch-feedback settings. Never
    // take over the vibrator or force feedback on devices that have disabled it.
    @ReactMethod public void selectionClick(){UiThreadUtil.runOnUiThread(()->{
        Activity current=getCurrentActivity();if(current==null||current.isFinishing()||current.isDestroyed())return;
        android.view.View root=current.getWindow().getDecorView();if(root.hasWindowFocus())root.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
    });}
    @ReactMethod public void copyText(String text,Promise p){UiThreadUtil.runOnUiThread(()->{try{android.content.ClipboardManager clip=(android.content.ClipboardManager)ctx.getSystemService(Context.CLIPBOARD_SERVICE);clip.setPrimaryClip(ClipData.newPlainText("画面描述",text));p.resolve(true);}catch(Exception e){fail(p,e);}});}
    private Activity activity(){Activity a=getCurrentActivity();if(a==null||a.isFinishing())throw new IllegalStateException("请回到手机界面后再试");return a;}
    private Uri shareUri(File file){return FileProvider.getUriForFile(ctx,ctx.getPackageName()+".media",file);}
    @ReactMethod public void copyImage(String file,Promise p){UiThreadUtil.runOnUiThread(()->{try{Uri uri=shareUri(media.get(file));android.content.ClipboardManager clip=(android.content.ClipboardManager)ctx.getSystemService(Context.CLIPBOARD_SERVICE);clip.setPrimaryClip(ClipData.newUri(ctx.getContentResolver(),"生图工作台",uri));p.resolve(true);}catch(Exception e){fail(p,e);}});}
    @ReactMethod public void shareImage(String file,Promise p){UiThreadUtil.runOnUiThread(()->{try{Uri uri=shareUri(media.get(file));Intent share=new Intent(Intent.ACTION_SEND).setType(MediaFiles.mime(file)).putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);share.setClipData(ClipData.newUri(ctx.getContentResolver(),"原图",uri));activity().startActivity(Intent.createChooser(share,"分享原图"));p.resolve(true);}catch(Exception e){fail(p,e);}});}
    @ReactMethod public void pick(Promise p){UiThreadUtil.runOnUiThread(()->{try{Activity a=activity();if(picker!=null||exporter!=null)throw new IllegalStateException("已有文件选择窗口");Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*").putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/png","image/jpeg","image/webp"}).putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);picker=p;try{a.startActivityForResult(i,PICK);}catch(Exception e){picker=null;throw e;}}catch(Exception e){fail(p,e);}});}
    @ReactMethod public void exportImage(String file,Promise p){try{File f=media.get(file);if(Build.VERSION.SDK_INT>=29){run(worker,p,()->{ContentResolver resolver=ctx.getContentResolver();ContentValues v=new ContentValues();v.put(MediaStore.Images.Media.DISPLAY_NAME,"生图-"+f.getName());v.put(MediaStore.Images.Media.MIME_TYPE,MediaFiles.mime(file));v.put(MediaStore.Images.Media.RELATIVE_PATH,Environment.DIRECTORY_PICTURES+"/生图工作台");v.put(MediaStore.Images.Media.IS_PENDING,1);Uri uri=resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,v);if(uri==null)throw new IOException("未能创建相册图片");try{writeUri(f,uri);v.clear();v.put(MediaStore.Images.Media.IS_PENDING,0);if(resolver.update(uri,v,null,null)<1)throw new IOException("相册未确认写入");return true;}catch(Exception e){resolver.delete(uri,null,null);throw e;}});}else UiThreadUtil.runOnUiThread(()->{try{Activity a=activity();if(exporter!=null||picker!=null)throw new IllegalStateException("已有文件选择窗口");Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(MediaFiles.mime(file)).putExtra(Intent.EXTRA_TITLE,"生图-"+f.getName());exporter=p;exporting=f;try{a.startActivityForResult(i,SAVE);}catch(Exception e){exporter=null;exporting=null;throw e;}}catch(Exception e){fail(p,e);}});}catch(Exception e){fail(p,e);}}
    private void writeUri(File f,Uri uri)throws IOException{try(InputStream in=new FileInputStream(f);OutputStream out=ctx.getContentResolver().openOutputStream(uri,"w")){if(out==null)throw new IOException("相册文件不可写");MediaFiles.copy(in,out,MediaFiles.RESULT);}}
    final ActivityEventListener listener=new BaseActivityEventListener(){@Override public void onActivityResult(Activity a,int request,int result,Intent data){if(request==PICK&&picker!=null){Promise p=picker;picker=null;if(result!=Activity.RESULT_OK||data==null){p.resolve("[]");return;}LinkedHashSet<Uri> uris=new LinkedHashSet<>();if(data.getData()!=null)uris.add(data.getData());ClipData clips=data.getClipData();if(clips!=null)for(int i=0;i<clips.getItemCount();i++)uris.add(clips.getItemAt(i).getUri());run(worker,p,()->{if(uris.size()>16)throw new IOException("一次最多添加 16 张参考图");JSONArray resultList=new JSONArray();long total=0;try{for(Uri uri:uris){if(uri==null||!"content".equals(uri.getScheme()))throw new IOException("请选择系统文件提供的图片");try(InputStream in=ctx.getContentResolver().openInputStream(uri)){if(in==null)throw new IOException("图片不可读");JSONObject d=media.importStream(in);resultList.put(d);if((total+=d.getLong("bytes"))>MediaFiles.TOTAL)throw new IOException("参考图合计不能超过 48 MB");}}return resultList;}catch(Exception e){for(int n=0;n<resultList.length();n++)media.discard(resultList.getJSONObject(n).getString("file"));throw e;}});}else if(request==SAVE&&exporter!=null){Promise p=exporter;File f=exporting;exporter=null;exporting=null;if(result!=Activity.RESULT_OK||data==null||data.getData()==null){p.resolve(false);return;}run(worker,p,()->{writeUri(f,data.getData());return true;});}}};
    @Override public void invalidate(){ctx.removeActivityEventListener(listener);ctx.removeLifecycleEventListener(lifecycle);worker.shutdown();store.shutdown();super.invalidate();}
}
