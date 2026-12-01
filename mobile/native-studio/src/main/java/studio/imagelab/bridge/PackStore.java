package studio.imagelab.bridge;

import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** User-selected resource archives: inert JSON and raster data only; never executable. */
final class PackStore {
    static final int MB = 1024*1024, ARCHIVE_LIMIT=160*MB, MANIFEST_LIMIT=9*MB, FILE_LIMIT=12*MB,
        EXPANDED_LIMIT=300*MB, ENTRY_LIMIT=6500, ITEM_LIMIT=7000, PACK_LIMIT=24;
    static final long TOTAL_LIMIT=720L*MB;
    private final File packs, work;
    PackStore(File root) throws IOException {
        packs=mkdir(new File(root,"packs"));work=mkdir(new File(root,"staging"));
        File[] leftovers=work.listFiles();if(leftovers!=null)for(File f:leftovers)erase(f);
        // A process may be killed between the two directory renames during replacement.
        File[] files=packs.listFiles();if(files!=null)for(File f:files)if(f.getName().startsWith(".old-")){
            File live=new File(packs,f.getName().substring(5));if(!live.exists()){if(!f.renameTo(live))throw new IOException("无法恢复资源包");}else erase(f);
        }
    }
    static File mkdir(File f)throws IOException{if(!f.isDirectory()&&!f.mkdirs())throw new IOException("本机空间不足或目录不可写");return f;}
    static void erase(File f){if(f.isDirectory()){File[] fs=f.listFiles();if(fs!=null)for(File child:fs)erase(child);}if(f.exists())f.delete();}
    static long size(File f){if(f.isFile())return f.length();long n=0;File[] fs=f.listFiles();if(fs!=null)for(File c:fs)n+=size(c);return n;}
    static String relative(String value)throws IOException{
        if(value==null)throw new IOException("缺少相对路径");String s=value.replace('\\','/');
        if(s.length()<1||s.length()>768||s.startsWith("/")||s.indexOf(':')>=0||s.indexOf('%')>=0||s.indexOf('?')>=0||s.indexOf('#')>=0)throw new IOException("资源路径不在包内");
        while(s.startsWith("./"))s=s.substring(2);if(s.endsWith("/"))s=s.substring(0,s.length()-1);
        String[] parts=s.split("/",-1);if(parts.length>14)throw new IOException("资源目录过深");
        for(String p:parts){if(p.isEmpty()||p.equals(".")||p.equals("..")||p.length()>240)throw new IOException("资源路径含非法分段");for(int i=0;i<p.length();i++)if(Character.isISOControl(p.charAt(i)))throw new IOException("资源路径含控制字符");}
        return s;
    }
    static File child(File root,String rel)throws IOException{
        File f=new File(root,relative(rel)).getCanonicalFile();if(!f.getPath().startsWith(root.getCanonicalPath()+File.separator))throw new IOException("资源路径超出包目录");return f;
    }
    static long copy(InputStream in,OutputStream out,long max)throws IOException{byte[] b=new byte[32768];long total=0;int n;while((n=in.read(b))!=-1){if(Thread.currentThread().isInterrupted())throw new IOException("操作已中断");total+=n;if(total>max)throw new IOException("超过资源大小上限");out.write(b,0,n);}return total;}
    static String read(File f,int max)throws IOException{if(!f.isFile()||f.length()>max)throw new IOException("资源不存在或过大");try(InputStream in=new FileInputStream(f);ByteArrayOutputStream out=new ByteArrayOutputStream((int)f.length())){copy(in,out,max);return new String(out.toByteArray(),StandardCharsets.UTF_8);}}
    static void write(File f,String s)throws IOException{try(OutputStream o=new FileOutputStream(f)){o.write(s.getBytes(StandardCharsets.UTF_8));}}
    interface Replace {void move(File from,File to)throws Exception;}
    static synchronized boolean settleCatalog(File candidate,File entry,boolean valid,Replace replace)throws Exception{
        if(!valid||!candidate.isFile()||candidate.lastModified()<entry.lastModified()){candidate.delete();return false;}
        replace.move(candidate,entry);return true;
    }
    // Only complete cache files contribute to retained storage; in-flight .part
    // files have separate per-request limits and are never exposed to readers.
    static synchronized void trimCache(File dir,long bytes,int max){trimCache(dir,bytes,max,null);}
    private static void trimCache(File dir,long bytes,int max,File keep){
        File[] entries=dir.listFiles(f->f.isFile()&&!f.getName().endsWith(".part"));if(entries==null)return;
        long size=0;for(File f:entries)size+=f.length();int count=entries.length;
        if(size<=bytes&&count<=max)return;
        Arrays.sort(entries,Comparator.comparingLong(File::lastModified).thenComparing(File::getName));
        for(File f:entries){if(size<=bytes&&count<=max)break;if(f.equals(keep))continue;long n=f.length();if(f.delete()){size-=n;count--;}}
    }
    static synchronized File restoreCacheEntry(File directory,File oldDirectory,String name,long bytes,int max){
        File target=new File(directory,name),old=new File(oldDirectory,name);
        // Preserve TTL and do not evict the entry being restored merely because it is old.
        if(!target.isFile()&&old.isFile()&&old.length()<=bytes&&old.renameTo(target))trimCache(directory,bytes,max,target);
        return target;
    }
    private static boolean image(String path){String p=path.toLowerCase(Locale.ROOT);return p.endsWith(".png")||p.endsWith(".jpg")||p.endsWith(".jpeg")||p.endsWith(".webp");}
    private static boolean isManifest(String path){return path.equals("manifest.json")||path.equals("index.json")||path.equals("pack.json");}
    /** Every entry (including discarded README/unknown types and directories) consumes the expansion budget. */
    static File extract(File archive,File target)throws IOException{
        if(archive.length()>ARCHIVE_LIMIT)throw new IOException("ZIP 超过 160 MB");
        long total=0;int count=0;File manifest=null;Set<String> used=new HashSet<>();
        try(ZipInputStream zip=new ZipInputStream(new BufferedInputStream(new FileInputStream(archive)))){
            ZipEntry e;OutputStream discard=new OutputStream(){public void write(int x){} public void write(byte[] b,int o,int l){}};
            while((e=zip.getNextEntry())!=null){if(++count>ENTRY_LIMIT)throw new IOException("ZIP 文件条目过多");
                String rel=relative(e.getName());boolean dir=e.isDirectory();if(!used.add(rel.toLowerCase(Locale.ROOT)))throw new IOException("ZIP 含重复路径");
                File f=child(target,rel);String name=f.getName().toLowerCase(Locale.ROOT);boolean meta=!dir&&isManifest(name);
                long limit=dir?0:meta?MANIFEST_LIMIT:FILE_LIMIT;limit=Math.min(limit,EXPANDED_LIMIT-total);
                if(e.getSize()>limit)throw new IOException("ZIP 内容超过上限");
                boolean keep=meta||(!dir&&image(name)); long n;
                if(keep){mkdir(f.getParentFile());try(OutputStream os=new BufferedOutputStream(new FileOutputStream(f))){n=copy(zip,os,limit);}}
                else{n=copy(zip,discard,limit);}
                total+=n;if(meta){if(manifest!=null)throw new IOException("ZIP 中有多个资源清单，请只保留一个");manifest=f;}
                zip.closeEntry();
            }
        }
        if(manifest==null)throw new IOException("ZIP 缺少 manifest.json、index.json 或 pack.json");return manifest;
    }
    private static String pick(JSONObject obj,int max,String... names){for(String n:names){Object v=obj.opt(n);if(v instanceof String||v instanceof Number){String s=v.toString().trim();if(!s.isEmpty())return s.substring(0,Math.min(s.length(),max));}}return "";}
    private static JSONArray tags(JSONObject obj,String... keys){JSONArray arr=null;for(String k:keys){arr=obj.optJSONArray(k);if(arr!=null)break;}JSONArray list=new JSONArray();if(arr!=null)for(int i=0;i<Math.min(24,arr.length());i++){Object v=arr.opt(i);if(v instanceof String&&!((String)v).trim().isEmpty())list.put(((String)v).trim().substring(0,Math.min(100,((String)v).trim().length())));}return list;}
    private static String localImage(File payload,File manifestDir,String rel){if(rel.isEmpty())return "";try{String path=relative(rel);if(!image(path))return "";File f=child(manifestDir,path);if(!f.isFile()||f.length()<=0||f.length()>FILE_LIMIT)return "";String prefix=payload.getCanonicalPath()+File.separator;String full=f.getCanonicalPath();return full.startsWith(prefix)?full.substring(prefix.length()).replace(File.separatorChar,'/'):"";}catch(IOException e){return "";}}
    private static void checkKind(String kind)throws IOException{if(!"prompts".equals(kind)&&!"gallery".equals(kind))throw new IOException("未知资源类型");}
    private static void checkKey(String key)throws IOException{if(key==null||!key.matches("(gallery|prompts):[a-z0-9][a-z0-9_-]{0,63}"))throw new IOException("无效的资源包编号");}
    private File installed(String key)throws IOException{checkKey(key);return new File(packs,key.replace(':','_'));}
    synchronized JSONObject install(String kind,InputStream input,String expectedId)throws Exception{
        checkKind(kind);File stage=mkdir(new File(work,"import-"+UUID.randomUUID()));File archive=new File(stage,"input"),payload=mkdir(new File(stage,"payload"));
        try{
            long length;try(OutputStream out=new BufferedOutputStream(new FileOutputStream(archive))){length=copy(input,out,ARCHIVE_LIMIT);}if(length<2)throw new IOException("资源包为空");
            File manifest;int a,b;try(InputStream sig=new FileInputStream(archive)){a=sig.read();b=sig.read();}
            if(a=='P'&&b=='K'){manifest=extract(archive,payload);if(!archive.delete())throw new IOException("无法清理压缩副本");}
            else{if(length>MANIFEST_LIMIT)throw new IOException("JSON 清单超过 9 MB，请选择 ZIP");manifest=new File(payload,"manifest.json");if(!archive.renameTo(manifest))throw new IOException("无法保存清单");}
            String json=read(manifest,MANIFEST_LIMIT);if(json.startsWith("\ufeff"))json=json.substring(1);JSONObject doc=new JSONObject(json);json=null;
            String id=pick(doc,128,"id","packId");if(!id.matches("[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}"))throw new IOException("清单 id 需为 1–64 位字母、数字、- 或 _");id=id.toLowerCase(Locale.ROOT);
            if(expectedId!=null&&!id.equals(expectedId))throw new IOException("下载内容与所选资源包不一致");String declared=pick(doc,30,"kind");if(!declared.isEmpty()&&!kind.equals(declared)&&!(kind.equals("prompts")&&declared.equals("prompt")))throw new IOException("资源包类型与当前页不符");
            JSONArray raw=doc.getJSONArray("items");if(raw.length()<1||raw.length()>ITEM_LIMIT)throw new IOException("资源包需要 1–7000 个条目");
            JSONArray rows=new JSONArray();Set<String> ids=new HashSet<>();boolean gallery=kind.equals("gallery");int damaged=0;
            for(int i=0;i<raw.length();i++){
                JSONObject x=raw.optJSONObject(i);if(x==null){damaged++;continue;}String rid=pick(x,180,"id","key","姿势编号");if(rid.isEmpty()||ids.contains(rid)){damaged++;continue;}String prompt=pick(x,40000,"prompt","提示词");
                String img=localImage(payload,manifest.getParentFile(),pick(x,768,"image","imageUrl","图片","图片地址","thumb","缩略图","preview","预览图"));
                String full=localImage(payload,manifest.getParentFile(),pick(x,768,"full","原图","preview","预览图","image"));if(full.isEmpty())full=img;if(img.isEmpty())img=full;
                if(gallery?full.isEmpty():prompt.isEmpty()){damaged++;continue;}
                String title=pick(x,300,"title","name","标题","imageAlt","姿势名称","服装名称");JSONObject r=new JSONObject().put("id",rid).put("title",title.isEmpty()?rid:title).put("description",pick(x,600,"description","promptPreview","描述"))
                    .put("section",pick(x,120,"section","分区")).put("group",pick(x,120,"group","体系","发长")).put("category",pick(x,200,"category","分类","分区"))
                    .put("styleSet",pick(x,160,"styleSet","风格类型")).put("styles",tags(x,"styles","风格")).put("scenes",tags(x,"scenes","场景")).put("tags",tags(x,"tags","标签"))
                    .put("code",pick(x,120,"code","姿势编号")).put("angle",pick(x,120,"angle","角度")).put("search",pick(x,450,"search","检索")).put("sensitive",x.optBoolean("sensitive",false))
                    .put("prompt",prompt).put("ratio",pick(x,24,"ratio","aspectRatio","画幅")).put("negativePrompt",pick(x,12000,"negativePrompt","negative_prompt","负面提示词")).put("thumb",img).put("full",full);
                rows.put(r);ids.add(rid);
            }
            if(rows.length()==0)throw new IOException(gallery?"没有可用参考图，请用 ZIP 同时包含清单与图片":"没有带 id 和 prompt 的有效条目");
            String key=kind+":"+id,label=pick(doc,220,"label","name");JSONObject info=new JSONObject().put("key",key).put("id",id).put("kind",kind).put("label",label.isEmpty()?id:label)
                .put("author",pick(doc,160,"author")).put("count",rows.length()).put("skipped",damaged).put("installedAt",System.currentTimeMillis());
            File rowsFile=new File(stage,"rows.json");write(rowsFile,rows.toString());if(rowsFile.length()>24L*MB)throw new IOException("整理后的清单超过 24 MB");
            write(new File(stage,"info.json"),info.toString());if(!manifest.delete())throw new IOException("无法整理资源清单");
            File dest=installed(key);File[] fs=packs.listFiles();if(!dest.exists()&&fs!=null&&fs.length>=PACK_LIMIT)throw new IOException("已达到 24 个资源包，请先移除不再使用的资源");
            if(size(packs)-size(dest)+size(stage)>TOTAL_LIMIT)throw new IOException("资源总量将超过 720 MB，请先移除旧资源包");
            File backup=new File(packs,".old-"+dest.getName());if(dest.exists()&&!dest.renameTo(backup))throw new IOException("无法更新原资源包");
            if(!stage.renameTo(dest)){if(backup.exists())backup.renameTo(dest);throw new IOException("资源包尚未保存");}erase(backup);return info;
        }finally{erase(stage);}
    }
    synchronized JSONArray list()throws Exception{JSONArray a=new JSONArray();File[] dirs=packs.listFiles();if(dirs!=null){Arrays.sort(dirs);for(File f:dirs)if(f.isDirectory()&&!f.getName().startsWith(".")){File info=new File(f,"info.json");if(info.isFile())a.put(new JSONObject(read(info,16384)));}}return a;}
    synchronized String rows(String key)throws IOException{return read(new File(installed(key),"rows.json"),24*MB);}
    synchronized File imageFile(String key,String rel)throws IOException{File root=new File(installed(key),"payload");if(!image(rel))throw new IOException("资源不是静态图片");File f=child(root,rel);if(!f.isFile()||f.length()<1||f.length()>FILE_LIMIT)throw new IOException("本机图片不存在或过大");return f;}
    synchronized void remove(String key)throws IOException{File f=installed(key);if(f.isDirectory()){File tmp=new File(work,"remove-"+UUID.randomUUID());if(!f.renameTo(tmp))throw new IOException("无法移除资源包");erase(tmp);}}
}
