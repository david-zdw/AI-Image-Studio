package studio.imagelab.bridge;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import com.facebook.react.bridge.*;
import org.json.JSONObject;
import okhttp3.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;

/** Standalone reader of allowlisted, public resources; no cookie jar or generation credentials. */
public final class ResourceModule extends ReactContextBaseJavaModule {
    private static final int PICK=0x31c6, MB=1024*1024, MAX_INDEX=24*MB, MAX_IMAGE=12*MB;
    private static final String GH="https://github.com/david-zdw/dsh-image-studio/releases/download/";
    private static final String[] PACK_URL={GH+"comfyui-pack-v2/comfyui-pack-v2.zip", GH+"handraw-pack-v1/handraw-pack-v1.zip"};
    private final ReactApplicationContext context;
    private final ExecutorService jobs=Executors.newFixedThreadPool(2);
    private final ThreadPoolExecutor images=new ThreadPoolExecutor(2,2,0L,TimeUnit.SECONDS,new ArrayBlockingQueue<Runnable>(40));
    private final OkHttpClient http=new OkHttpClient.Builder().cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false)
        .connectTimeout(10,TimeUnit.SECONDS).readTimeout(28,TimeUnit.SECONDS).callTimeout(70,TimeUnit.SECONDS).build();
    private final OkHttpClient packHttp=http.newBuilder().readTimeout(50,TimeUnit.SECONDS).callTimeout(7,TimeUnit.MINUTES).build();
    private volatile PackStore packs; private MediaFiles media; private Promise picking;private String pickKind;
    public ResourceModule(ReactApplicationContext context){super(context);this.context=context;context.addActivityEventListener(picker);}
    @Override public String getName(){return "StudioResources";}
    private synchronized PackStore store()throws IOException{if(packs==null)packs=new PackStore(new File(context.getFilesDir(),"resource-library"));return packs;}
    private synchronized MediaFiles media(){if(media==null)media=new MediaFiles(context);return media;}
    private interface Work{String run()throws Exception;}
    private static void async(ExecutorService executor,Promise p,Work work){try{executor.execute(()->{try{p.resolve(work.run());}catch(Exception e){fail(p,e);}});}catch(RejectedExecutionException e){p.reject("busy","素材读取繁忙，请稍后重试");}}
    private static void fail(Promise p,Exception e){String msg=e.getMessage();if(msg==null||msg.trim().isEmpty()||msg.contains("://")||msg.contains("/data/"))msg="资源不可用，请检查网络、文件格式或剩余空间";p.reject("library",msg.substring(0,Math.min(msg.length(),220)));}
    @ReactMethod public void getSfw(Promise p){p.resolve(context.getSharedPreferences("library-options",0).getBoolean("sfw",true));}
    @ReactMethod public void setSfw(boolean enabled,Promise p){context.getSharedPreferences("library-options",0).edit().putBoolean("sfw",enabled).apply();p.resolve(enabled);}
    private final ExecutorService promptCommandsIO=Executors.newSingleThreadExecutor();
    @ReactMethod public void loadPromptCommandStyles(Promise p){async(promptCommandsIO,p,()->
        context.getSharedPreferences("prompt-command-styles",0).getString("styles-v1","[]"));}
    @ReactMethod public void savePromptCommandStyles(String json,Promise p){async(promptCommandsIO,p,()->{
        if(json==null||json.length()>4096)throw new IOException("无效的自定义风格");
        org.json.JSONArray styles=new org.json.JSONArray(json);Set<String> names=new HashSet<>();
        if(styles.length()>24)throw new IOException("自定义风格已达上限");
        for(int i=0;i<styles.length();i++){
            JSONObject entry=styles.getJSONObject(i);Object name=entry.opt("name"),weight=entry.opt("weight");
            if(!(name instanceof String)||!((String)name).matches("[A-Za-z0-9_\\u3400-\\u4DBF\\u4E00-\\u9FFF][A-Za-z0-9_.\\u3400-\\u4DBF\\u4E00-\\u9FFF-]{0,31}")||!names.add((String)name)
                ||!(weight instanceof Integer)||((Integer)weight)<0||((Integer)weight)>100)throw new IOException("无效的自定义风格");
        }
        if(!context.getSharedPreferences("prompt-command-styles",0).edit().putString("styles-v1",styles.toString()).commit())throw new IOException("未能保存自定义风格");
        return "true";
    });}
    private final ExecutorService favoriteIO=Executors.newSingleThreadExecutor();
    private static final int MAX_FAVORITE_BYTES=9*MB;
    private static final Set<String> DISCOVERY_SOURCES=new HashSet<>(Arrays.asList("storyboard","comfy","upma","navxd","canghe","motuart"));
    @ReactMethod public void readInspirationSources(Promise p){async(favoriteIO,p,()->context.getSharedPreferences("library-options",0).getString("discovery-sources-v1","[\"storyboard\",\"comfy\"]"));}
    @ReactMethod public void writeInspirationSources(String json,Promise p){async(favoriteIO,p,()->{
        if(json==null||json.length()>120)throw new IOException("无效的推荐来源");
        org.json.JSONArray list=new org.json.JSONArray(json);Set<String> unique=new HashSet<>();
        if(list.length()<1||list.length()>DISCOVERY_SOURCES.size())throw new IOException("请至少选择一个推荐来源");
        for(int i=0;i<list.length();i++){Object source=list.get(i);if(!(source instanceof String)||!DISCOVERY_SOURCES.contains(source)||!unique.add((String)source))throw new IOException("无效的推荐来源");}
        if(!context.getSharedPreferences("library-options",0).edit().putString("discovery-sources-v1",list.toString()).commit())throw new IOException("未能保存推荐来源");
        return "true";
    });}
    private File favoriteFile(){return new File(context.getFilesDir(),"inspiration-favorites-v1.json");}
    @ReactMethod public void readInspirationFavorites(Promise p){async(favoriteIO,p,()->{
        File file=favoriteFile();if(!file.isFile())return "[]";
        if(file.length()>MAX_FAVORITE_BYTES)throw new IOException("收藏文件超过容量限制");
        try(InputStream in=new FileInputStream(file);ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[16384];int n;while((n=in.read(buf))!=-1){if(out.size()+n>MAX_FAVORITE_BYTES)throw new IOException("收藏文件超过容量限制");out.write(buf,0,n);}
            String raw=new String(out.toByteArray(),StandardCharsets.UTF_8);new org.json.JSONArray(raw);return raw;
        }
    });}
    @ReactMethod public void writeInspirationFavorites(String json,Promise p){async(favoriteIO,p,()->{
        if(json==null||json.length()>3000000)throw new IOException("收藏容量已满");
        byte[] data=json.getBytes(StandardCharsets.UTF_8);if(data.length>MAX_FAVORITE_BYTES||new org.json.JSONArray(json).length()>150)throw new IOException("收藏容量已满");
        File target=favoriteFile(),temp=new File(target.getParentFile(),target.getName()+".part");
        try{try(FileOutputStream out=new FileOutputStream(temp)){out.write(data);out.getFD().sync();}android.system.Os.rename(temp.getAbsolutePath(),target.getAbsolutePath());return "true";}finally{temp.delete();}
    });}
    private File cache(String bucket)throws IOException{return PackStore.mkdir(new File(context.getCacheDir(),"resource-"+bucket));}
    private static String hash(String s)throws Exception{byte[] b=MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));char[] hex="0123456789abcdef".toCharArray(),out=new char[b.length*2];for(int i=0;i<b.length;i++){out[2*i]=hex[(b[i]>>4)&15];out[2*i+1]=hex[b[i]&15];}return new String(out);}
    private static final long CATALOG_TTL=12*3600_000L;
    private File offline(String bucket)throws IOException{return PackStore.mkdir(new File(context.getNoBackupFilesDir(),"resource-"+bucket+"-v1"));}
    private File indexDir(String url)throws IOException{return offline(url.startsWith("https://motuart.com/")&&url.matches(".*/[0-9]{1,15}/?")?"details":"catalogs");}
    private static final int CATALOG_COUNT=96,DETAIL_COUNT=128,THUMB_COUNT=450;
    private static final long CATALOG_BYTES=64L*MB,DETAIL_BYTES=24L*MB,THUMB_BYTES=32L*MB;
    private File indexFile(String url,String key)throws IOException{
        File dir=indexDir(url),oldDir=new File(context.getCacheDir(),"resource-catalogs");
        boolean detail=dir.getName().startsWith("resource-details");
        return PackStore.restoreCacheEntry(dir,oldDir,key+".txt",detail?DETAIL_BYTES:CATALOG_BYTES,detail?DETAIL_COUNT:CATALOG_COUNT);
    }
    private static boolean clean(HttpUrl u){return u!=null&&u.isHttps()&&u.port()==443&&u.username().isEmpty()&&u.password().isEmpty()&&u.fragment()==null;}
    private static boolean host(String h,String domain){return h.equals(domain)||h.endsWith("."+domain);}
    static boolean allowed(HttpUrl u,String mode){
        if(!clean(u))return false;String h=u.host(),path=u.encodedPath(),q=u.query();
        if(mode.equals("zip"))return (h.equals("github.com")&&(u.toString().equals(PACK_URL[0])||u.toString().equals(PACK_URL[1])))
            ||((h.equals("release-assets.githubusercontent.com")||h.equals("objects.githubusercontent.com"))&&path.startsWith("/github-production-release-asset-"));
        if(mode.equals("asset"))return (h.equals("ai-pose-gallery.anhao.app")&&path.matches("/(img|thumbs)/[a-zA-Z0-9_./-]+\\.(?i:jpe?g|png|webp)")&&!path.contains(".."))
            ||host(h,"navxd.com")&&path.startsWith("/wp-content/uploads/")||host(h,"upma.cn")&&path.startsWith("/website-assets/image-prompts/")
            ||host(h,"canghe.ai")&&path.startsWith("/images/")||h.equals("api.motuart.com")&&path.startsWith("/api/v1/static/prompts/");
        if(mode.equals("index"))return (h.equals("navxd.com")&&path.matches("/prompt-template-library(?:/[a-z0-9-]+)?/?")&&q!=null&&q.matches("cat=image&pg=[1-9][0-9]{0,2}(?:&style=[a-z0-9-]+)?(?:&type=t2i|&type=i2i)?(?:&origin=own|&origin=curated)?"))
            ||(q==null&&((h.equals("www.upma.cn")&&path.matches("/image-prompts/?"))||(h.equals("gpt-image2.canghe.ai")&&path.equals("/cases.json"))
            ||(h.equals("motuart.com")&&path.matches("/prompts/[a-z0-9-]+(?:/[0-9]{1,15})?/?"))||(h.equals("ai-pose-gallery.anhao.app")&&path.matches("/data/(pose|costume|portrait)-zh\\.json"))));
        return false;
    }
    private Response get(String address,String mode,long max)throws Exception{
        if(address==null||address.length()>2400)throw new IOException("无效的资源地址");HttpUrl u=HttpUrl.parse(address);
        for(int n=0;n<5;n++){
            if(!allowed(u,mode))throw new IOException("来源或跳转地址不在公开资源清单内");
            Request req=new Request.Builder().url(u).header("User-Agent","ImageStudioMobile/1.0 (public catalog reader)").header("Accept",mode.equals("index")?"application/json,text/html;q=0.9,*/*;q=0.3":mode.equals("asset")?"image/*":"application/zip,application/octet-stream").build();
            Response r=(mode.equals("zip")?packHttp:http).newCall(req).execute();int code=r.code();
            if(r.isRedirect()){String location=r.header("Location");r.close();if(location==null)throw new IOException("跳转地址缺失");u=u.resolve(location);continue;}
            if(!r.isSuccessful()||r.body()==null){r.close();throw new IOException("公开来源返回 HTTP "+code+"；可稍后重试");}
            if(r.body().contentLength()>max){r.close();throw new IOException("公开资源超过下载上限");}return r;
        }
        throw new IOException("资源重定向过多");
    }
    private static String indexKey(String url)throws Exception{
        if(url==null||url.length()>1500||!allowed(HttpUrl.parse(url),"index"))throw new IOException("仅可读取内置公开目录");
        return hash(url);
    }
    private long catalogClock;
    private synchronized long nextCatalogVersion(){return catalogClock=Math.max(catalogClock+1,System.currentTimeMillis());}
    private static JSONObject catalog(File file,boolean cached,boolean stale)throws Exception{
        return new JSONObject().put("body",PackStore.read(file,MAX_INDEX)).put("cached",cached).put("stale",stale);
    }
    @ReactMethod public void readCachedInspirationCatalog(String url,Promise p){async(jobs,p,()->{
        String key=indexKey(url);File entry=indexFile(url,key);
        return entry.isFile()?catalog(entry,true,System.currentTimeMillis()-entry.lastModified()>CATALOG_TTL).toString():"{}";
    });}
    @ReactMethod public void readCatalog(String url,boolean refresh,Promise p){async(jobs,p,()->{
        String key=indexKey(url);File entry=indexFile(url,key);
        if(!refresh&&entry.isFile()&&System.currentTimeMillis()-entry.lastModified()<=CATALOG_TTL)return catalog(entry,true,false).toString();
        long started=nextCatalogVersion();File pending=cache("catalog-candidates");String nonce=UUID.randomUUID().toString();
        File staged=new File(pending,key+"-"+nonce+".part"),candidate=new File(pending,key+"-"+nonce+".candidate");
        try{
            boolean noStore;
            try(Response r=get(url,"index",MAX_INDEX);OutputStream os=new BufferedOutputStream(new FileOutputStream(staged))){noStore=r.cacheControl().noStore();if(PackStore.copy(r.body().byteStream(),os,MAX_INDEX)<2)throw new IOException("公开目录为空");}
            if(noStore)return catalog(staged,false,false).put("noStore",true).toString();
            if(!staged.setLastModified(started)||!staged.renameTo(candidate))throw new IOException("无法暂存公开目录");
            String result=catalog(candidate,false,false).put("pending",nonce).toString();PackStore.trimCache(pending,80L*MB,12);return result;
        }catch(Exception e){candidate.delete();if(!entry.isFile())throw e;return catalog(entry,true,true).toString();}finally{staged.delete();}
    });}
    @ReactMethod public void finishCatalog(String url,String nonce,boolean valid,Promise p){async(jobs,p,()->{
        String key=indexKey(url);if(nonce==null||!nonce.matches("[0-9a-f-]{36}"))throw new IOException("无效的目录暂存编号");
        File entry=indexFile(url,key),dir=entry.getParentFile(),candidate=new File(cache("catalog-candidates"),key+"-"+nonce+".candidate");
        if(PackStore.settleCatalog(candidate,entry,valid,(from,to)->android.system.Os.rename(from.getPath(),to.getPath()))){boolean detail=dir.getName().startsWith("resource-details");PackStore.trimCache(dir,detail?DETAIL_BYTES:CATALOG_BYTES,detail?DETAIL_COUNT:CATALOG_COUNT);}
        return !valid&&entry.isFile()?catalog(entry,true,true).toString():"{}";
    });}
    @ReactMethod public void listPacks(Promise p){async(jobs,p,()->store().list().toString());}
    @ReactMethod public void openPack(String key,Promise p){async(jobs,p,()->store().rows(key));}
    @ReactMethod public void removePack(String key,Promise p){async(jobs,p,()->{store().remove(key);return "{}";});}
    @ReactMethod public void pullPack(String id,Promise p){async(jobs,p,()->{
        String url="comfyui".equals(id)?PACK_URL[0]:"handraw".equals(id)?PACK_URL[1]:null;if(url==null)throw new IOException("未知公开资源包");
        try(Response r=get(url,"zip",PackStore.ARCHIVE_LIMIT)){return store().install("prompts",r.body().byteStream(),id).toString();}
    });}
    private final ActivityEventListener picker=new BaseActivityEventListener(){
        @Override public void onActivityResult(Activity a,int code,int result,Intent data){if(code!=PICK)return;Promise p;String kind;synchronized(ResourceModule.this){p=picking;kind=pickKind;picking=null;pickKind=null;}if(p==null)return;
            if(result!=Activity.RESULT_OK||data==null||data.getData()==null){p.reject("cancelled","已取消选择");return;}Uri uri=data.getData();
            if(!"content".equals(uri.getScheme())||uri.getAuthority()==null||uri.getAuthority().startsWith(context.getPackageName())){p.reject("library","只接受系统文件选择器返回的外部文档");return;}
            async(jobs,p,()->{try(InputStream in=context.getContentResolver().openInputStream(uri)){if(in==null)throw new IOException("文件无法打开");return store().install(kind,in,null).toString();}});
        }
    };
    @ReactMethod public void pickPack(String kind,Promise p){if(!"prompts".equals(kind)&&!"gallery".equals(kind)){p.reject("library","未知资源类型");return;}
        context.runOnUiQueueThread(()->{Activity a=getCurrentActivity();if(a==null){p.reject("library","应用当前不在前台");return;}synchronized(this){if(picking!=null){p.reject("busy","另一个选择器尚未关闭");return;}picking=p;pickKind=kind;}
            try{Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"application/zip","application/x-zip-compressed","application/json","text/json","text/plain","application/octet-stream"});i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);a.startActivityForResult(i,PICK);}catch(Exception e){synchronized(this){picking=null;pickKind=null;}fail(p,e);}});
    }
    private File publicThumbnail(String path)throws Exception{return PackStore.restoreCacheEntry(offline("previews"),new File(context.getCacheDir(),"resource-thumbnails"),hash(path)+".jpg",THUMB_BYTES,THUMB_COUNT);}
    @ReactMethod public void cachedInspirationThumbnail(String path,Promise p){async(images,p,()->{
        if(path==null||path.length()>1800||!allowed(HttpUrl.parse(path),"asset"))return "{}";
        File jpeg=publicThumbnail(path);if(jpeg.isFile())jpeg.setLastModified(System.currentTimeMillis());
        return jpeg.isFile()?new JSONObject().put("uri",Uri.fromFile(jpeg).toString()).toString():"{}";
    });}
    @ReactMethod public void thumbnail(String key,String path,Promise p){async(images,p,()->renderPreview(key,path,false));}
    // Larger previews are requested only by an explicit tap. Keep them separate
    // from the offline thumbnails so a few large photos cannot evict the grid.
    @ReactMethod public void previewLarge(String key,String path,Promise p){async(images,p,()->renderPreview(key,path,true));}
    private String renderPreview(String key,String path,boolean large)throws Exception{
        final long maxBytes=large?24L*MB:THUMB_BYTES;
        final int maxEntries=large?24:THUMB_COUNT;
        File source=null,download=null,jpeg;
        if(key==null||key.isEmpty()){if(path==null||path.length()>1800||!allowed(HttpUrl.parse(path),"asset"))throw new IOException("未知的图片来源");jpeg=large?new File(cache("large-case-previews"),hash(path)+".jpg"):publicThumbnail(path);}
        else{source=store().imageFile(key,path);jpeg=new File(cache(large?"large-case-previews":"thumbnails"),hash(key+"|"+path+"|"+source.lastModified()+"|"+source.length())+".jpg");}
        File dir=jpeg.getParentFile();if(!jpeg.isFile()){
            File stage=null;boolean noStore=false;
            try{
                if(source==null){download=File.createTempFile("img-",".part",cache("preview-render"));try(Response r=get(path,"asset",MAX_IMAGE);OutputStream os=new BufferedOutputStream(new FileOutputStream(download))){noStore=r.cacheControl().noStore();PackStore.copy(r.body().byteStream(),os,MAX_IMAGE);}source=download;}
                String ext=MediaFiles.extension(source);if(ext.equals("gif"))throw new IOException("不支持动态缩略图");Bitmap b=MediaFiles.bitmap(source,large?1800:500);
                try{
                    if(noStore){
                        ByteArrayOutputStream o=new ByteArrayOutputStream();
                        if(!b.compress(Bitmap.CompressFormat.JPEG,80,o))throw new IOException("不能生成缩略图");
                        return new JSONObject().put("uri","data:image/jpeg;base64,"+android.util.Base64.encodeToString(o.toByteArray(),android.util.Base64.NO_WRAP)).put("noStore",true).toString();
                    }
                    stage=File.createTempFile("thumb-",".part",dir);
                    try(OutputStream o=new BufferedOutputStream(new FileOutputStream(stage))){if(!b.compress(Bitmap.CompressFormat.JPEG,80,o))throw new IOException("不能生成缩略图");}
                }finally{b.recycle();}
                if(!stage.renameTo(jpeg)&&!jpeg.isFile())throw new IOException("缩略图缓存写入失败");PackStore.trimCache(dir,maxBytes,maxEntries);
            }finally{if(stage!=null)stage.delete();if(download!=null)download.delete();}}
        if(!jpeg.isFile())throw new IOException("缩略图不可用");jpeg.setLastModified(System.currentTimeMillis());return new JSONObject().put("uri",Uri.fromFile(jpeg).toString()).toString();
    }
    @ReactMethod public void addReference(String key,String path,Promise p){async(jobs,p,()->{
        if(key!=null&&!key.isEmpty()){try(InputStream in=new FileInputStream(store().imageFile(key,path))){return media().importStream(in).toString();}}
        try(Response r=get(path,"asset",MAX_IMAGE)){return media().importStream(r.body().byteStream()).toString();}
    });}
    @Override public void invalidate(){context.removeActivityEventListener(picker);synchronized(this){if(picking!=null)picking.reject("cancelled","应用已关闭");picking=null;}http.dispatcher().cancelAll();packHttp.dispatcher().cancelAll();images.shutdownNow();jobs.shutdownNow();favoriteIO.shutdown();super.invalidate();}
}
