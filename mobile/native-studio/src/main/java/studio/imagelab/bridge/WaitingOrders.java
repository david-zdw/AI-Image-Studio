package studio.imagelab.bridge;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Offline queue. The store shares its transaction lock and receipt slot with Journal. */
final class WaitingOrders {
    static final int LIMIT = 8, MAX_JSON = 360_000, MAX_PROMPT = 100_000;
    static final String QUEUE_KEY = "waiting" + "_orders_v1", RECEIPT_KEY = "receipt";
    private static final int REF_BYTES = 12 * 1024 * 1024, TOTAL_BYTES = 48 * 1024 * 1024;
    private static final Pattern UUID_ID = Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
    private static final Pattern FILE_ID = Pattern.compile(UUID_ID.pattern() + "\\.(jpg|png|webp)");
    private static final Pattern MODEL = Pattern.compile("[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}");
    private static final Pattern CONTROLS = Pattern.compile("[\\p{Cc}&&[^\\n\\r\\t]]");
    private static final Pattern AT_REF = Pattern.compile("@参考图[\\s\\p{Z}\\uFEFF]*([0-9]+)");
    private static final String[] OPTION_FIELDS = {"complexity", "outputFormat", "frameCount", "frameDurationMs"};
    interface Store {
        Object lock();
        String get(String name, String fallback);
        default int extraWaitingLocked() throws JSONException {return 0;}
        // Null receipt means leave the existing receipt untouched. One durable commit for both keys.
        void write(String queue, String receipt) throws IOException;
    }
    interface Reference {
        long bytes(String id) throws Exception;
        JSONObject describe(String id) throws Exception;
    }
    private final Store store;
    private final Reference media;
    WaitingOrders(Store store, Reference media) {this.store=store;this.media=media;}

    private JSONArray read() throws JSONException {return new JSONArray(store.get(QUEUE_KEY,"[]"));}
    JSONArray load() throws Exception {
        JSONArray rows;
        synchronized(store.lock()){rows=read();}
        // File metadata/thumbnail work and app bridge calls do not hold the transaction lock.
        for(int i=0;i<rows.length();i++)describe(rows.getJSONObject(i));
        return rows;
    }
    static JSONObject readSource(String raw) throws Exception {
        if(raw==null||raw.length()>MAX_JSON||raw.getBytes(StandardCharsets.UTF_8).length>MAX_JSON)
            throw new IllegalArgumentException("等候任务参数过长");
        return new JSONObject(raw);
    }
    JSONObject enqueue(String raw) throws Exception {return enqueueSnapshot(readSource(raw));}
    JSONObject enqueueSnapshot(JSONObject source) throws Exception {
        JSONObject snapshot=snapshot(source);
        JSONObject row=new JSONObject().put("ticket",UUID.randomUUID().toString())
                .put("createdAt",System.currentTimeMillis()).put("snapshot",snapshot);
        JSONObject plan=source.getJSONObject("plan");
        validatePlan(snapshot,plan);
        row.put("planHash",fingerprint(plan));
        // Return current descriptors, not the input URIs or native absolute paths on disk.
        JSONObject result=describe(new JSONObject(row.toString()));
        if(result.optBoolean("invalid"))throw new IllegalArgumentException("等候任务的参考图不可用，请重新选择");
        synchronized(store.lock()){
            JSONArray rows=read();
            if(rows.length()+store.extraWaitingLocked()>=LIMIT)throw new IllegalStateException("最多保存 8 笔待发任务");
            store.write(rows.put(row).toString(),null);
        }
        return result;
    }
    boolean cancel(String ticket) throws Exception {
        if(ticket==null||!UUID_ID.matcher(ticket).matches())return false;
        synchronized(store.lock()){
            JSONArray rows=read();int i=find(rows,ticket);
            if(i<0)return false;
            store.write(without(rows,i).toString(),null);
            return true;
        }
    }
    JSONObject prepare(String ticket, JSONObject plan) throws Exception {
        JSONObject row;
        synchronized(store.lock()){
            requireNoReceipt();
            JSONArray rows=read();int i=find(rows,ticket);
            if(i<0)throw unavailable();
            row=rows.getJSONObject(i);
        }
        JSONObject snapshot=row.getJSONObject("snapshot");
        validatePlan(snapshot,plan);
        if(!row.getString("planHash").equals(fingerprint(plan)))throw mismatch();
        checkFiles(snapshot.getJSONArray("refs"));
        return snapshot;
    }
    void claim(String ticket, JSONObject receipt) throws Exception {
        synchronized(store.lock()){
            requireNoReceipt();
            JSONArray rows=read();int i=find(rows,ticket);
            if(i<0)throw unavailable();
            if(!ticket.equals(receipt.optString("id"))||!"generating".equals(receipt.optString("phase")))throw mismatch();
            store.write(without(rows,i).toString(),receipt.toString());
        }
    }
    // Process job ledger claims a single validated waiting ticket in the same durable
    // transaction that writes the replacement ledger. Nothing here starts a request.
    int countLocked() throws JSONException { return read().length(); }
    String removeForJobLocked(String ticket, JSONObject plan) throws Exception {
        JSONArray rows=read();int i=find(rows,ticket);
        if(i<0)throw unavailable();
        if(!rows.getJSONObject(i).getString("planHash").equals(fingerprint(plan)))throw mismatch();
        return without(rows,i).toString();
    }
    JSONObject prepareJob(String ticket, JSONObject plan) throws Exception {
        JSONObject row;
        synchronized(store.lock()){
            JSONArray rows=read();int i=find(rows,ticket);
            if(i<0)throw unavailable();
            row=rows.getJSONObject(i);
        }
        JSONObject snapshot=row.getJSONObject("snapshot");
        validatePlan(snapshot,plan);
        if(!row.getString("planHash").equals(fingerprint(plan)))throw mismatch();
        checkFiles(snapshot.getJSONArray("refs"));
        return snapshot;
    }
    private void requireNoReceipt(){
        if(store.get(RECEIPT_KEY,null)!=null)throw new IllegalStateException("还有一笔未结束的请求，请先处理取回记录");
    }
    private static IllegalStateException unavailable(){return new IllegalStateException("该等候任务已取消、已派发或不存在");}
    private static IllegalArgumentException mismatch(){return new IllegalArgumentException("重建的请求与冻结的等候任务不一致，请取消后重新确认");}
    private static int find(JSONArray rows,String ticket)throws JSONException{
        if(ticket!=null&&UUID_ID.matcher(ticket).matches())for(int i=0;i<rows.length();i++)if(ticket.equals(rows.getJSONObject(i).optString("ticket")))return i;
        return -1;
    }
    private static JSONArray without(JSONArray rows,int remove)throws JSONException{
        JSONArray next=new JSONArray();
        for(int i=0;i<rows.length();i++)if(i!=remove)next.put(rows.getJSONObject(i));
        return next;
    }
    private JSONObject describe(JSONObject row)throws Exception{
        row.remove("planHash");
        JSONObject snapshot=row.getJSONObject("snapshot");JSONArray refs=snapshot.getJSONArray("refs"), view=new JSONArray();
        boolean invalid=false;long sum=0;
        for(int i=0;i<refs.length();i++){
            JSONObject ref=refs.getJSONObject(i);String id=ref.getString("file");
            try{
                long bytes=checkedBytes(id);sum+=bytes;
                JSONObject d=media.describe(id);
                if(!id.equals(d.optString("file"))||bytes!=d.optLong("bytes"))throw new IOException("参考图失效");
                view.put(d);
            }catch(Exception e){invalid=true;view.put(new JSONObject().put("file",id).put("missing",true));}
        }
        snapshot.put("refs",view);
        if(invalid||sum>TOTAL_BYTES)row.put("invalid",true);
        return row;
    }
    private long checkedBytes(String id)throws Exception{
        if(!FILE_ID.matcher(id).matches())throw new IllegalArgumentException("无效的参考图编号");
        long bytes=media.bytes(id);
        if(bytes<=0||bytes>REF_BYTES)throw new IOException("参考图大小已超限或文件不可用");
        return bytes;
    }
    private void checkFiles(JSONArray refs)throws Exception{
        long sum=0;
        for(int i=0;i<refs.length();i++)sum+=checkedBytes(refs.getJSONObject(i).getString("file"));
        if(sum>TOTAL_BYTES)throw new IOException("参考图合计不能超过 48 MB");
    }

    static JSONObject snapshot(JSONObject source)throws Exception{
        String id=Gateway.provider(source.getString("id"));
        JSONObject in=source.getJSONObject("input"), profile=source.getJSONObject("profile"), mode=source.getJSONObject("mode");
        String prompt=trim(in.getString("prompt"));
        // Do not mutate a confirmed prompt or silently truncate it. Reject control data/oversize.
        if(prompt.isEmpty()||prompt.length()>MAX_PROMPT||CONTROLS.matcher(prompt).find())throw new IllegalArgumentException("等候提示词为空、包含控制字符或过长");
        JSONObject safeInput=new JSONObject().put("prompt",prompt), safeProfile=new JSONObject(), safeMode=new JSONObject();
        URI base=Gateway.endpoint(id,trim(profile.optString("baseUrl",defaultBase(id))));
        if(base.toString().length()>1024||"api.example.com".equalsIgnoreCase(base.getHost()))throw new IllegalArgumentException("请填写有效的通道地址");
        safeProfile.put("baseUrl",base.toASCIIString().replaceFirst("/+$",""));
        String fallbackPath=id.equals("seedream")?"/api/v3/images/generations":"/v1/images/generations";
        if(id.equals("nanobanana")&&!"openai".equals(profile.optString("schema")))fallbackPath="/v1beta/models/gemini-2.5-flash-image:generateContent";
        String path=trim(profile.optString("endpointPath",fallbackPath));
        if(path.length()>200||!path.matches("/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*")||path.startsWith("//"))throw new IllegalArgumentException("等候任务接口路径无效");
        Gateway.endpoint(id,Gateway.origin(base)+path);
        safeProfile.put("endpointPath",path);
        if(id.equals("nanobanana"))safeProfile.put("schema","openai".equals(profile.optString("schema"))?"openai":"gemini");
        if(id.equals("openai-compatible"))safeProfile.put("schema","minimax".equals(profile.optString("schema"))?"minimax":"openai");
        copyParameters(profile,safeProfile);copyParameters(in,safeInput);
        copyOptions(mode,safeMode);copyOptions(in,safeInput);
        JSONArray refs=source.getJSONArray("refs"), cleanRefs=new JSONArray();
        if(refs.length()>16)throw new IllegalArgumentException("最多保存 16 张参考图");
        HashSet<String> unique=new HashSet<>();
        for(int i=0;i<refs.length();i++){
            String file=refs.getJSONObject(i).getString("file");
            if(!FILE_ID.matcher(file).matches()||!unique.add(file))throw new IllegalArgumentException("参考图标识无效或重复");
            cleanRefs.put(new JSONObject().put("file",file));
        }
        String parent=source.optString("parentId","");
        if(!parent.isEmpty()&&!UUID_ID.matcher(parent).matches())throw new IllegalArgumentException("作品来源编号无效");
        return new JSONObject().put("id",id).put("profile",safeProfile).put("mode",safeMode)
                .put("input",safeInput).put("refs",cleanRefs).put("parentId",parent);
    }
    private static String defaultBase(String id){
        switch(id){
            case "agnes":return "https://apihub.agnes-ai.cn";
            case "openai":return "https://api.openai.com";
            case "grok":return "https://api.x.ai";
            case "minimax":return "https://api.minimax.io";
            case "seedream":return "https://ark.cn-beijing.volces.com";
            case "nanobanana":return "https://generativelanguage.googleapis.com";
            default:return "https://api.example.com";
        }
    }
    private static void copyParameters(JSONObject from,JSONObject to)throws JSONException{
        copyString(from,to,"model",MODEL);
        copyString(from,to,"size",Pattern.compile("(?i)(?:auto|[1-4](?:\\.5)?k|[0-9]{2,5}x[0-9]{2,5})"));
        copyString(from,to,"ratio",Pattern.compile("(?:auto|[0-9]{1,3}:[0-9]{1,3})"));
        copyString(from,to,"quality",Pattern.compile("[A-Za-z][A-Za-z0-9_-]{0,23}"));
    }
    private static void copyOptions(JSONObject from,JSONObject to)throws JSONException{
        copyString(from,to,"complexity",Pattern.compile("auto|low|medium|high"));
        copyString(from,to,"outputFormat",Pattern.compile("png|jpeg|webp|gif"));
        copyInt(from,to,"frameCount",2,16);copyInt(from,to,"frameDurationMs",20,2000);
    }
    private static void copyString(JSONObject from,JSONObject to,String key,Pattern allowed)throws JSONException{
        if(!from.has(key))return;
        Object value=from.opt(key);
        if(!(value instanceof String))throw new IllegalArgumentException("等候任务参数格式无效");
        String v=trim((String)value);
        if(!v.isEmpty()&&!allowed.matcher(v).matches())throw new IllegalArgumentException("等候任务参数格式无效");
        to.put(key,v);
    }
    private static void copyInt(JSONObject from,JSONObject to,String key,int min,int max)throws JSONException{
        if(!from.has(key))return;
        Object value=from.opt(key);
        if(!(value instanceof Number))throw new IllegalArgumentException("等候任务动画参数无效");
        double n=((Number)value).doubleValue();
        if(!(n>=min&&n<=max)||n!=(int)n)throw new IllegalArgumentException("等候任务动画参数无效");
        to.put(key,(int)n);
    }
    private static String trim(String value){return value.replaceAll("^[\\s\\p{Z}\\uFEFF]+|[\\s\\p{Z}\\uFEFF]+$","");}

    private static String kind(JSONObject snapshot)throws JSONException{
        String id=snapshot.getString("id"), schema=snapshot.getJSONObject("profile").optString("schema");
        if(id.equals("nanobanana")||id.equals("openai-compatible"))return schema;
        return id;
    }
    private static void validatePlan(JSONObject snapshot,JSONObject plan)throws Exception{
        JSONObject profile=snapshot.getJSONObject("profile"), input=snapshot.getJSONObject("input");
        JSONArray refs=snapshot.getJSONArray("refs"), files=plan.getJSONArray("files");
        String id=snapshot.getString("id"), kind=kind(snapshot);
        URI base=Gateway.endpoint(id,profile.getString("baseUrl")), url=Gateway.endpoint(id,plan.getString("url"));
        String origin=Gateway.origin(base), auth=kind.equals("gemini")?(base.getHost().equalsIgnoreCase("generativelanguage.googleapis.com")?"google":"google+bearer"):"bearer";
        boolean multipart=kind.equals("openai")&&refs.length()>0;
        if(!id.equals(plan.optString("provider"))||!origin.equals(plan.optString("credentialOrigin"))||!origin.equals(Gateway.origin(url))
                ||!auth.equals(plan.optString("auth"))||!"POST".equals(plan.optString("method"))||!Boolean.FALSE.equals(plan.opt("retryGeneration"))
                ||!(multipart?"multipart":"json").equals(plan.optString("encoding"))||plan.optInt("referenceCount",-1)!=refs.length())throw mismatch();
        String model=plan.getString("model"), configured=input.optString("model",profile.optString("model"));
        if(!MODEL.matcher(model).matches()||(!configured.isEmpty()&&!configured.equals(model)))throw mismatch();
        String endpoint=profile.getString("endpointPath");
        if(kind.equals("gemini"))endpoint="/v1beta/models/"+model+":generateContent";
        else if(refs.length()>0&&(multipart||kind.equals("grok")||kind.equals("minimax")))
            endpoint=endpoint.contains("/generations")?endpoint.replaceFirst("/generations/?$","/edits"):"/v1/images/edits";
        String path=base.getRawPath();
        if(path.endsWith("/v1")&&endpoint.startsWith("/v1/"))endpoint=endpoint.substring(3);
        if(!URI.create(path+endpoint).normalize().getRawPath().equals(url.normalize().getRawPath()))throw mismatch();
        JSONObject body=plan.getJSONObject("body");
        String upstream=AT_REF.matcher(input.getString("prompt")).replaceAll(kind.equals("minimax")?"image $1":"参考图$1");
        List<String> seen=new ArrayList<>();
        int markerCount=0;
        if(kind.equals("gemini")){
            JSONArray contents=body.getJSONArray("contents");
            JSONObject content=contents.getJSONObject(0);JSONArray parts=content.getJSONArray("parts");
            if(contents.length()!=1||!"user".equals(content.optString("role"))||parts.length()!=1+refs.length()
                    ||parts.getJSONObject(0).length()!=1||!upstream.equals(parts.getJSONObject(0).opt("text")))throw mismatch();
            for(int i=1;i<parts.length();i++){
                JSONObject part=parts.getJSONObject(i), data=part.getJSONObject("inlineData");
                if(part.length()!=1||data.length()!=2)throw mismatch();
                String file=marker(data.getJSONObject("data"),"base64");
                if(!mime(file).equals(data.optString("mimeType")))throw mismatch();
                seen.add(file);markerCount++;
            }
        }else {
            if(!upstream.equals(body.opt("prompt"))||!model.equals(body.opt("model")))throw mismatch();
            if(multipart){
                for(int i=0;i<files.length();i++){
                    JSONObject file=files.getJSONObject(i);String name=file.getString("file");
                    if(!mime(name).equals(file.optString("mime")))throw mismatch();
                    seen.add(name);
                }
            }else {
                JSONObject container=kind.equals("agnes")?body.optJSONObject("extra_body"):body;
                String key=kind.equals("agnes")||kind.equals("seedream")?"image":"images";
                if(container!=null&&container.has(key)){
                    JSONArray embedded=container.getJSONArray(key);
                    for(int i=0;i<embedded.length();i++){
                        JSONObject item=embedded.getJSONObject(i);
                        if(kind.equals("minimax")){if(item.length()!=1)throw mismatch();item=item.getJSONObject("image_url");}
                        seen.add(marker(item,"data-url"));markerCount++;
                    }
                }
            }
        }
        if((!multipart&&files.length()!=0)||seen.size()!=refs.length()||markerCount!=countMarkers(body,0))throw mismatch();
        for(int i=0;i<seen.size();i++)if(!seen.get(i).equals(refs.getJSONObject(i).getString("file")))throw mismatch();
    }
    private static String mime(String file){return file.endsWith(".jpg")?"image/jpeg":file.endsWith(".webp")?"image/webp":"image/png";}
    private static String marker(JSONObject mark,String encoding)throws JSONException{
        String file=mark.getString("$studioFile");
        if(mark.length()!=2||!encoding.equals(mark.optString("as"))||!FILE_ID.matcher(file).matches())throw mismatch();
        return file;
    }
    private static int countMarkers(Object value,int depth)throws JSONException{
        if(depth>20)throw mismatch();
        int n=0;
        if(value instanceof JSONObject){JSONObject o=(JSONObject)value;if(o.has("$studioFile"))return 1;
            Iterator<String> keys=o.keys();while(keys.hasNext())n+=countMarkers(o.get(keys.next()),depth+1);
        }else if(value instanceof JSONArray){JSONArray a=(JSONArray)value;for(int i=0;i<a.length();i++)n+=countMarkers(a.get(i),depth+1);}
        return n;
    }
    static JSONObject receiptMeta(JSONObject snapshot,JSONObject plan)throws JSONException{
        JSONObject input=snapshot.getJSONObject("input"), options=new JSONObject();
        for(String field:new String[]{"model","size","ratio","quality"})if(input.has(field))options.put(field,input.get(field));
        for(String field:OPTION_FIELDS)if(input.has(field))options.put(field,input.get(field));
        JSONObject meta=new JSONObject().put("prompt",input.getString("prompt")).put("parentId",snapshot.getString("parentId"))
                .put("referenceCount",snapshot.getJSONArray("refs").length()).put("options",options);
        for(String field:new String[]{"model","size","ratio","quality"})meta.put(field,plan.optString(field));
        return meta;
    }
    static String fingerprint(JSONObject plan)throws Exception{
        StringBuilder data=new StringBuilder();canonical(plan,data,0);
        byte[] hash=MessageDigest.getInstance("SHA-256").digest(data.toString().getBytes(StandardCharsets.UTF_8));
        StringBuilder hex=new StringBuilder(64);
        for(byte b:hash)hex.append(Character.forDigit((b>>>4)&15,16)).append(Character.forDigit(b&15,16));
        return hex.toString();
    }
    private static void canonical(Object value,StringBuilder out,int depth)throws JSONException{
        if(depth>20)throw mismatch();
        if(value instanceof JSONObject){JSONObject o=(JSONObject)value;ArrayList<String> keys=new ArrayList<>();for(Iterator<String> it=o.keys();it.hasNext();)keys.add(it.next());Collections.sort(keys);
            out.append('{');for(String k:keys){out.append(JSONObject.quote(k)).append(':');canonical(o.get(k),out,depth+1);out.append(',');}out.append('}');
        }else if(value instanceof JSONArray){JSONArray a=(JSONArray)value;out.append('[');for(int i=0;i<a.length();i++){canonical(a.get(i),out,depth+1);out.append(',');}out.append(']');}
        else if(value==JSONObject.NULL||value instanceof Boolean||value instanceof Number)out.append(value);
        else out.append(JSONObject.quote((String)value));
    }
}
