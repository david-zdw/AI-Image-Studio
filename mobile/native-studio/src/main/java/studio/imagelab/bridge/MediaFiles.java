package studio.imagelab.bridge;

import android.content.Context;
import android.graphics.*;
import android.media.ExifInterface;
import android.net.Uri;
import org.json.*;
import java.io.*;
import java.util.*;

/** All paths (including those from JS) resolve through an opaque, typed file identifier. */
final class MediaFiles {
    static final int MB=1024*1024, REF=12*MB, TOTAL=48*MB, RESULT=40*MB;
    final File originals, refs, thumbs, temp;
    MediaFiles(Context c){ originals=dir(c.getFilesDir(),"artworks");refs=dir(c.getFilesDir(),"references");thumbs=dir(c.getFilesDir(),"thumbs");temp=dir(c.getCacheDir(),"studio-work");
        long now=System.currentTimeMillis(); cleanBefore(temp,now-86400000L); cleanReferences(now-30L*86400000L); }
    static File dir(File root,String name){File f=new File(root,name);if(!f.isDirectory()&&!f.mkdirs())throw new IllegalStateException("无法打开本机图库");return f;}
    private static void cleanBefore(File dir,long cutoff){File[] files=dir.listFiles();if(files!=null)for(File f:files)if(f.isFile()&&f.lastModified()<cutoff)f.delete();}
    private void cleanReferences(long cutoff){File[] files=refs.listFiles();if(files!=null)for(File f:files)if(f.isFile()&&f.lastModified()<cutoff){new File(thumbs,f.getName()+".jpg").delete();f.delete();}}
    File part() throws IOException{return File.createTempFile("media-",".part",temp);}
    File get(String name){if(name==null||!name.matches("[a-f0-9-]{36}\\.(jpg|png|webp|gif)"))throw new IllegalArgumentException("无效的图片编号");File f=new File(originals,name);if(f.isFile())return f;f=new File(refs,name);if(f.isFile())return f;throw new IllegalStateException("本机图片已不存在");}
    static long copy(InputStream in,OutputStream out,long max)throws IOException{byte[] b=new byte[32768];long n=0;int r;while((r=in.read(b))!=-1){n+=r;if(n>max)throw new IOException("文件超过本机大小上限");out.write(b,0,r);}if(n==0)throw new IOException("收到空文件");return n;}
    static String extension(File f)throws IOException{byte[] b=new byte[12];try(DataInputStream s=new DataInputStream(new FileInputStream(f))){s.readFully(b);}if((b[0]&255)==137&&b[1]==80&&b[2]==78&&b[3]==71&&b[4]==13&&b[5]==10&&b[6]==26&&b[7]==10)return "png";if((b[0]&255)==255&&(b[1]&255)==216&&(b[2]&255)==255)return "jpg";if(b[0]=='R'&&b[1]=='I'&&b[2]=='F'&&b[3]=='F'&&b[8]=='W'&&b[9]=='E'&&b[10]=='B'&&b[11]=='P')return "webp";if(b[0]=='G'&&b[1]=='I'&&b[2]=='F'&&b[3]=='8'&&(b[4]=='7'||b[4]=='9')&&b[5]=='a')return "gif";throw new IOException("返回内容不是 PNG、JPEG、WebP 或 GIF 图片");}
    static String mime(String name){return name.endsWith(".jpg")?"image/jpeg":name.endsWith(".webp")?"image/webp":name.endsWith(".gif")?"image/gif":"image/png";}
    static BitmapFactory.Options bounds(File f)throws IOException{BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;BitmapFactory.decodeFile(f.getPath(),o);if(o.outWidth<1||o.outHeight<1||(long)o.outWidth*o.outHeight>100_000_000L||Math.max(o.outWidth,o.outHeight)>32000)throw new IOException("图片尺寸无效或过大，请先缩小图片");return o;}
    static int orientation(File f){try{return new ExifInterface(f.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION,1);}catch(Exception e){return 1;}}
    static Bitmap bitmap(File f,int max)throws IOException{BitmapFactory.Options o=bounds(f);int n=1;while(Math.max(o.outWidth,o.outHeight)/n>max||((long)o.outWidth*o.outHeight/n/n)>((long)max*max))n*=2;o.inJustDecodeBounds=false;o.inSampleSize=n;Bitmap b=BitmapFactory.decodeFile(f.getPath(),o);if(b==null)throw new IOException("无法解码图片");int ex=orientation(f);if(ex>=2&&ex<=8){Matrix m=new Matrix();switch(ex){case 2:m.setScale(-1,1);break;case 3:m.setRotate(180);break;case 4:m.setScale(1,-1);break;case 5:m.setRotate(90);m.postScale(-1,1);break;case 6:m.setRotate(90);break;case 7:m.setRotate(-90);m.postScale(-1,1);break;case 8:m.setRotate(-90);break;}Bitmap next=Bitmap.createBitmap(b,0,0,b.getWidth(),b.getHeight(),m,true);if(next!=b)b.recycle();b=next;}return b;}
    synchronized JSONObject accept(File staging,boolean artwork)throws Exception{
        if(staging.length()<=0||staging.length()>(artwork?RESULT:REF))throw new IOException(artwork?"图片超过 40 MB":"单张参考图不能超过 12 MB");String ext=extension(staging);if(!artwork&&ext.equals("gif"))throw new IOException("参考图不支持动图，请选择静态图片");bounds(staging);
        String name=UUID.randomUUID()+"."+ext;File dest=new File(artwork?originals:refs,name);if(!staging.renameTo(dest))throw new IOException("本机图片未能保存");try{return describe(dest);}catch(Exception e){discard(name);throw e;}
    }
    private static final String[] ART_EXT={"png","jpg","webp","gif"};
    File jobStage(String id,String suffix){
        if(!JobLedger.validId(id)||!(suffix.equals(".part")||suffix.equals(".received")))throw new IllegalArgumentException("无效的任务编号");
        return new File(originals,"job-"+id+suffix);
    }
    boolean hasJobMedia(String id){
        if(!JobLedger.validId(id))return false;
        if(jobStage(id,".received").isFile())return true;
        return existingArtwork(id)!=null;
    }
    private File existingArtwork(String id){
        for(String ext:ART_EXT){File f=new File(originals,id+"."+ext);if(f.isFile())return f;}
        return null;
    }
    void commitJobStage(String id)throws Exception{
        File part=jobStage(id,".part"), received=jobStage(id,".received");
        if(part.length()<1||part.length()>RESULT)throw new IOException("返回图片为空或超过 40 MB");
        extension(part);bounds(part);
        try(RandomAccessFile f=new RandomAccessFile(part,"rw")){f.getFD().sync();}
        if(!part.renameTo(received))throw new IOException("未能保存收到的原图");
    }
    synchronized JSONObject acceptJob(String id)throws Exception{
        if(!JobLedger.validId(id))throw new IllegalArgumentException("无效的任务编号");
        File dest=existingArtwork(id);
        if(dest==null){
            File stage=jobStage(id,".received");
            dest=new File(originals,id+"."+extension(stage));
            if(!stage.renameTo(dest))throw new IOException("本机作品未能保存");
        }
        // Keep original intact if thumbnail or preferences fail; a later claim can finish it.
        return describe(dest);
    }
    void clearJobParts(String id,boolean discardOriginal){
        if(!JobLedger.validId(id))return;
        jobStage(id,".part").delete();
        if(discardOriginal){jobStage(id,".received").delete();File f=existingArtwork(id);if(f!=null)discard(f.getName());}
    }
    JSONObject importStream(InputStream in)throws Exception{File tmp=part();try{try(OutputStream o=new FileOutputStream(tmp)){copy(in,o,REF);}return accept(tmp,false);}finally{tmp.delete();}}
    synchronized JSONObject describe(File f)throws Exception{String name=f.getName();BitmapFactory.Options o=bounds(f);int ex=orientation(f);boolean swap=ex>=5&&ex<=8;File thumb=new File(thumbs,name+".jpg");if(!thumb.isFile()){Bitmap b=bitmap(f,1100);File t=part();try{try(OutputStream os=new FileOutputStream(t)){if(!b.compress(Bitmap.CompressFormat.JPEG,86,os))throw new IOException("预览图未保存");}if(!t.renameTo(thumb))throw new IOException("无法写入预览图");}finally{b.recycle();t.delete();}}
        return new JSONObject().put("file",name).put("mime",mime(name)).put("bytes",f.length()).put("uri",Uri.fromFile(f).toString()).put("thumb",Uri.fromFile(thumb).toString()).put("width",swap?o.outHeight:o.outWidth).put("height",swap?o.outWidth:o.outHeight);}
    void discard(String name){try{File f=get(name);f.delete();new File(thumbs,name+".jpg").delete();}catch(RuntimeException ignored){}}
    void discardArtwork(String name){
        if(name==null||name.length()<37||!JobLedger.validId(name.substring(0,36))||
                !Arrays.asList(".png",".jpg",".webp",".gif").contains(name.substring(36)))return;
        // Do not use get(): gallery deletion must never fall back to references.
        try{
            File artwork=new File(originals,name);
            if(artwork.isFile()&&artwork.delete()&&!new File(refs,name).exists())new File(thumbs,name+".jpg").delete();
        }catch(SecurityException ignored){/* The journal deletion has already committed. */}
    }
    JSONObject annotated(String name,JSONArray points)throws Exception{if(points.length()<1||points.length()>20)throw new IllegalArgumentException("请选择 1 至 20 个标注点");Bitmap source=bitmap(get(name),2560),b=source.copy(Bitmap.Config.ARGB_8888,true);source.recycle();File t=part();try{Canvas c=new Canvas(b);Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);float radius=Math.max(9,Math.min(b.getWidth(),b.getHeight())*.026f);for(int i=0;i<points.length();i++){JSONObject m=points.getJSONObject(i);double u=m.getDouble("x"),v=m.getDouble("y");if(!(u>=0&&u<=1&&v>=0&&v<=1))throw new IllegalArgumentException("标注坐标无效");float x=Math.max(radius,Math.min(b.getWidth()-radius,(float)u*b.getWidth())),y=Math.max(radius,Math.min(b.getHeight()-radius,(float)v*b.getHeight()));p.setColor(Color.WHITE);c.drawCircle(x,y,radius,p);p.setColor(0xff235c4e);c.drawCircle(x,y,radius*.84f,p);p.setColor(Color.WHITE);p.setTextAlign(Paint.Align.CENTER);p.setTypeface(Typeface.DEFAULT_BOLD);p.setTextSize(radius);c.drawText(String.valueOf(i+1),x,y-(p.ascent()+p.descent())/2,p);}try(OutputStream os=new FileOutputStream(t)){if(!b.compress(Bitmap.CompressFormat.PNG,100,os))throw new IOException("标注未保存");}return accept(t,false);}finally{t.delete();b.recycle();}}
}
