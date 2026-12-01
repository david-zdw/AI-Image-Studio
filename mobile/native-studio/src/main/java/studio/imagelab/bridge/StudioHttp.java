package studio.imagelab.bridge;

import okhttp3.*;
import okio.BufferedSink;
import org.json.*;
import android.util.Base64OutputStream;
import android.util.Base64;
import android.os.SystemClock;
import java.io.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.TimeUnit;

final class StudioHttp {
    interface Credentials {
        String get(String scope)throws Exception;
        default String getForEndpoint(String scope,boolean cleartext)throws Exception{
            if(cleartext)throw new IllegalArgumentException("此地址未确认使用明文 HTTP");
            return get(scope);
        }
    }
    private static final long POST_BUDGET=15*60_000L, POLL_BUDGET=15*60_000L, DOWNLOAD_BUDGET=5*60_000L;
    private static final String POLL_LATER="已保留任务编号；暂未取到结果，可再次查单，不会重新生成。";
    private static final String DOWNLOAD_LATER="已保留原图链接；暂未取到原图，可再次下载，不会重新生成。";
    final MediaFiles media;final Credentials keys;final Journal journal;final OkHttpClient http;
    private final GenerationTransport generation;
    private final ReadRetry.Pause pause;
    StudioHttp(MediaFiles m,Credentials k,Journal j){this(m,k,j,new OkHttpClient.Builder());}
    // Tests inject loopback DNS/CA and optionally shorten retry pauses.
    StudioHttp(MediaFiles m,Credentials k,Journal j,OkHttpClient.Builder base){this(m,k,j,base,Thread::sleep);}
    StudioHttp(MediaFiles m,Credentials k,Journal j,OkHttpClient.Builder base,ReadRetry.Pause pause){
        media=m;keys=k;journal=j;this.pause=pause;
        http=base.connectTimeout(25,TimeUnit.SECONDS).readTimeout(300,TimeUnit.SECONDS).writeTimeout(300,TimeUnit.SECONDS)
                .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).cookieJar(CookieJar.NO_COOKIES).build();
        generation=new GenerationTransport(http,POST_BUDGET);
    }
    private static void utf(OutputStream out,String s)throws IOException{out.write(s.getBytes(StandardCharsets.UTF_8));}
    private static final MediaType JSON_TYPE=MediaType.parse("application/json; charset=utf-8");
    private File reference(String name)throws IOException{File f=media.get(name);if(f.length()<1||f.length()>MediaFiles.REF||name.endsWith(".gif"))throw new IOException("参考图必须为 12 MB 以内的 PNG、JPEG 或 WebP");return f;}
    private void visit(Object obj,OutputStream out,long[] measure,int depth)throws Exception{if(depth>20)throw new IllegalArgumentException("请求结构过深");if(obj instanceof JSONObject){JSONObject v=(JSONObject)obj;if(v.has("$studioFile")){String name=v.getString("$studioFile");File f=reference(name);String as=v.getString("as");if(!as.equals("data-url")&&!as.equals("base64"))throw new IllegalArgumentException("未知图片编码");if(out==null){if(++measure[0]>16||(measure[1]+=f.length())>MediaFiles.TOTAL)throw new IOException("参考图数量或总大小超过上限");return;}utf(out,"\"");if(as.equals("data-url"))utf(out,"data:"+MediaFiles.mime(name)+";base64,");try(InputStream in=new FileInputStream(f);OutputStream enc=new Base64OutputStream(out,Base64.NO_WRAP|Base64.NO_CLOSE)){MediaFiles.copy(in,enc,MediaFiles.REF);}utf(out,"\"");return;}
        if(out!=null)utf(out,"{");Iterator<String> it=v.keys();boolean first=true;while(it.hasNext()){String key=it.next();if(out!=null)utf(out,(first?"":",")+JSONObject.quote(key)+":");visit(v.get(key),out,measure,depth+1);first=false;}if(out!=null)utf(out,"}");}
        else if(obj instanceof JSONArray){JSONArray arr=(JSONArray)obj;if(out!=null)utf(out,"[");for(int i=0;i<arr.length();i++){if(out!=null&&i>0)utf(out,",");visit(arr.get(i),out,measure,depth+1);}if(out!=null)utf(out,"]");}else if(out!=null)utf(out,obj==null||obj==JSONObject.NULL?"null":obj instanceof Number||obj instanceof Boolean?obj.toString():JSONObject.quote(String.valueOf(obj)));}
    private RequestBody oneShot(RequestBody body){return new RequestBody(){public boolean isOneShot(){return true;}public MediaType contentType(){return body.contentType();}public long contentLength()throws IOException{return body.contentLength();}public void writeTo(BufferedSink s)throws IOException{body.writeTo(s);}};}
    private RequestBody body(JSONObject plan)throws Exception{JSONObject b=plan.getJSONObject("body");JSONArray files=plan.optJSONArray("files");if("multipart".equals(plan.optString("encoding"))){MultipartBody.Builder m=new MultipartBody.Builder().setType(MultipartBody.FORM);Iterator<String> it=b.keys();while(it.hasNext()){String k=it.next();m.addFormDataPart(k,b.get(k).toString());}if(files==null||files.length()>16)throw new IOException("参考图数量无效");long sum=0;for(int i=0;i<files.length();i++){JSONObject f=files.getJSONObject(i);String name=f.getString("file");File file=reference(name);if((sum+=file.length())>MediaFiles.TOTAL)throw new IOException("参考图合计不能超过 48 MB");m.addFormDataPart("image","reference-"+(i+1)+name.substring(name.lastIndexOf('.')),RequestBody.create(MediaType.parse(MediaFiles.mime(name)),file));}return oneShot(m.build());}
        long[] sizes={0,0};visit(b,null,sizes,0);if(sizes[0]==0)return oneShot(RequestBody.create(JSON_TYPE,b.toString()));return new RequestBody(){public boolean isOneShot(){return true;}public MediaType contentType(){return JSON_TYPE;}public void writeTo(BufferedSink s)throws IOException{try{visit(b,s.outputStream(),null,0);}catch(IOException e){throw e;}catch(Exception e){throw new IOException("无法编码参考图");}}};}
    private Request.Builder builder(String raw,String provider,String origin,String auth,boolean signed)throws Exception{
        URI u=signed?Gateway.secure(raw,true):Gateway.endpoint(provider,raw);
        HttpUrl wire=HttpUrl.get(u.toASCIIString());
        if(!Gateway.origin(u).equals(Gateway.origin(wire.uri())))throw new IllegalArgumentException("服务地址规范化后与原地址不一致");
        String scope=signed?(Gateway.origin(u).equals(origin)?Gateway.scope(provider,origin):null):Gateway.apiScope(provider,u,origin);
        boolean cleartext=Gateway.cleartext(u);
        if(cleartext&&"none".equals(auth))throw new IllegalArgumentException("无效的明文请求");
        Request.Builder b=new Request.Builder().url(wire).header("Accept","application/json,image/*");
        if(!"none".equals(auth)&&!"google".equals(auth)&&!"bearer".equals(auth)&&!"google+bearer".equals(auth))throw new IllegalArgumentException("未知认证方式");
        if(scope!=null&&!"none".equals(auth)){
            String key=keys.getForEndpoint(scope,cleartext);
            if("google".equals(auth)||"google+bearer".equals(auth))b.header("x-goog-api-key",key);
            if("bearer".equals(auth)||"google+bearer".equals(auth))b.header("Authorization","Bearer "+key);
        }
        return b;
    }
    static IOException status(int code){String hint=code==401||code==403?"请检查对应通道的密钥、权限或链接有效期":code==402?"服务商余额不足":code==429?"服务商限流，请稍后再试":code==400||code==422?"请检查模型、图片尺寸、提示词或内容审核":code==404?"请检查网关路径及模型名":code>=300&&code<400?"生成接口发生重定向，请在设置中直接填写可信 HTTPS 终点":"请检查服务商状态";return new IOException("服务商 HTTP "+code+"："+hint);}
    private Response call(Request req,long millis)throws IOException{Call c=http.newCall(req);c.timeout().timeout(Math.max(1,millis),TimeUnit.MILLISECONDS);return c.execute();}
    private static String smallBody(Response r,int max)throws IOException{if(r.body()==null)throw new IOException("服务商未返回数据");ByteArrayOutputStream o=new ByteArrayOutputStream();try(InputStream in=r.body().byteStream()){MediaFiles.copy(in,o,max);}return o.toString("UTF-8");}
    JSONArray models(JSONObject plan)throws Exception{Request req=builder(plan.getString("url"),plan.getString("provider"),plan.getString("credentialOrigin"),plan.getString("auth"),false).get().build();try(Response r=call(req,35000)){if(!r.isSuccessful())throw status(r.code());Object raw=new JSONTokener(smallBody(r,4*MediaFiles.MB)).nextValue();JSONArray a=raw instanceof JSONArray?(JSONArray)raw:raw instanceof JSONObject?((JSONObject)raw).optJSONArray("data"):null;if(a==null&&raw instanceof JSONObject)a=((JSONObject)raw).optJSONArray("models");if(a==null)throw new IOException("网关没有返回模型列表，可手动填写模型");LinkedHashSet<String> unique=new LinkedHashSet<>();for(int i=0;i<a.length()&&unique.size()<1500;i++){Object ob=a.get(i);String id=ob instanceof JSONObject?((JSONObject)ob).optString("id",((JSONObject)ob).optString("name","")):ob instanceof String?(String)ob:"";id=id.replaceFirst("^models/","");if(id.matches("[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}"))unique.add(id);}return new JSONArray(unique);}}
    // Actual bridge tasks enter through StudioJobs. A Work handle and each HTTP call
    // belong to exactly one durable ID, including redirects and read-only recovery.
    private Response jobCall(Request req,long millis,StudioJobs.Work work)throws IOException{
        boolean read="GET".equals(req.method());
        Call c=read?http.newCall(req):generation.newCall(req);c.timeout().timeout(Math.max(1,millis),TimeUnit.MILLISECONDS);
        work.call=c;
        try{return c.execute();}catch(IOException e){throw read?ReadRetry.transport(e):e;}
    }
    private static void checkJobRead(Response response,JobFailure.Secrets secrets)throws IOException{
        if(response.isSuccessful())return;
        JobFailure error=httpFailure(response,secrets,false);
        if(ReadRetry.transientStatus(response.code()))throw new ReadRetry.Temporary(
                ReadRetry.retryAfter(response.header("Retry-After"),System.currentTimeMillis()),error);
        throw error;
    }
    private static JobFailure.Secrets diagnosticSecrets(Request req,String prompt){
        String key=req.header("x-goog-api-key");
        String authorization=req.header("Authorization");
        if(key==null&&authorization!=null&&authorization.startsWith("Bearer "))key=authorization.substring(7);
        return new JobFailure.Secrets(key,prompt);
    }
    private static JobFailure.Secrets diagnosticSecrets(Request req,JSONObject receipt){
        JSONObject meta=receipt.optJSONObject("meta");
        return diagnosticSecrets(req,meta==null?null:meta.optString("prompt",null));
    }
    private static JobFailure httpFailure(Response r,JobFailure.Secrets secrets,boolean definite){
        byte[] body=new byte[0];
        ResponseBody b=r.body();
        if(b!=null&&b.contentLength()<=65536){
            okio.BufferedSource source=b.source();
            okio.Timeout timeout=source.timeout();
            boolean deadline=timeout.hasDeadline();long original=deadline?timeout.deadlineNanoTime():0;
            long limit=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
            timeout.deadlineNanoTime(deadline?Math.min(original,limit):limit);
            try{if(!source.request(65537L))body=source.readByteArray();}
            catch(IOException unavailable){/* The HTTP status alone is reliable. */}
            finally{if(deadline)timeout.deadlineNanoTime(original);else timeout.clearDeadline();}
        }
        return ImageReply.httpFailure(body,r.code(),secrets,definite);
    }
    private static long remaining(long start,long budget){return budget-(SystemClock.elapsedRealtime()-start);}
    Request prepareJobRequest(JSONObject plan,JSONObject receipt)throws Exception{
        return builder(plan.getString("url"),receipt.getString("provider"),receipt.getString("origin"),receipt.getString("auth"),false).post(body(plan)).build();
    }
    void sendJob(JSONObject plan,JSONObject receipt,StudioJobs.Work work)throws Exception{
        String id=receipt.getString("id");
        Request prepared=prepareJobRequest(plan,receipt);
        // Optional RFC 7240 hint only for confirmed custom HTTPS compatible orders.
        Request req="openai-compatible".equals(receipt.getString("provider"))&&prepared.url().isHttps()
                ?prepared.newBuilder().header("Prefer","respond-async").build():prepared;
        JSONObject sending=new JSONObject(receipt.toString()).put("phase",JobLedger.GENERATING);
        journal.transition(id,JobLedger.QUEUED,sending); // Synchronously committed before the only POST.
        long start=SystemClock.elapsedRealtime();
        long trustedInitialDue=0;
        String prompt=plan.getJSONObject("body").optString("prompt",null);
        JobFailure.Secrets secrets=prompt==null||prompt.isEmpty()?diagnosticSecrets(req,receipt):diagnosticSecrets(req,prompt);
        try(TransferWakeLock hold=work.keepTransferAwake(POST_BUDGET);Response r=jobCall(req,POST_BUDGET,work)){
            if(!r.isSuccessful()){
                // Preserve the existing 408, 5xx and redirect billing ambiguity even when the reason is known.
                throw httpFailure(r,secrets,r.code()>=400&&r.code()<500&&r.code()!=408);
            }
            ImageReply reply=new ImageReply();
            boolean acceptedStatus=r.code()==202;
            String location=(acceptedStatus||r.code()==200)?r.header("Location"):null;
            long retryAfter=ReadRetry.retryAfter(r.header("Retry-After"),System.currentTimeMillis());
            long notBefore=retryAfter>0?ReadRetry.after(retryAfter):0;
            boolean complete=true;
            final JSONObject[] checkpoint={sending};
            if(acceptedStatus||r.code()==200)reply.acknowledgement=accepted->{
                try{
                    // Unlike a 202, a 200 is not by itself proof of async acceptance.
                    if(acceptedStatus||RemoteReply.status(accepted,location,req.url().uri(),receipt.getString("origin"))!=null)
                        checkpoint[0]=checkpointReceipt(checkpoint[0],accepted,location,req.url().uri(),start,notBefore,retryAfter,false);
                }catch(Exception e){throw new IOException("无法保存服务商原始回执",e);}
            };
            try{readJobReply(r,sending,false,reply);}
            catch(ReadRetry.Temporary|com.fasterxml.jackson.core.io.JsonEOFException incomplete){
                // Recover only the durable original handle, not partial image data or an unconfirmed order.
                if(!JobLedger.REMOTE.equals(checkpoint[0].optString("phase"))||!reply.hasAcceptedId())throw incomplete;
                complete=false;reply.file=false;reply.url=null;
            }catch(com.fasterxml.jackson.core.JsonProcessingException malformed){
                throw JobFailure.noResponse("服务商返回的数据无法识别。");
            }
            JobFailure failure=reply.failure(secrets,JobLedger.REMOTE.equals(checkpoint[0].optString("phase")));
            if(failure!=null)throw failure;
            sending=checkpoint[0];sending.put("requestMs",SystemClock.elapsedRealtime()-start);
            if(reply.jobId!=null){
                sending=checkpointReceipt(sending,reply,location,req.url().uri(),start,notBefore,retryAfter,complete&&longPollDelay(retryAfter));
                if(complete&&JobLedger.hasStatusUrl(sending))trustedInitialDue=notBefore;
            }
            // An acceptance/pending envelope may include a preview, not a final image.
            if(!acceptedStatus&&!reply.pending()&&(reply.url!=null||reply.file))commitReply(sending,reply,0);
            else if(reply.jobId==null)throw JobFailure.noResponse("服务商的响应没有可取回的图片或任务编号。");
        }catch(JobFailure failure){
            JSONObject current=journal.job(id);
            if(current!=null&&JobLedger.GENERATING.equals(current.optString("phase"))){
                String phase=failure.definite?JobLedger.FAILED:JobLedger.UNKNOWN;
                current.put("phase",phase).put("requestMs",SystemClock.elapsedRealtime()-start).put("autoBlocked",true);
                failure.put(current,StudioJobs.phaseMessage(failure.reason,phase,JobLedger.GENERATING));
                journal.transition(id,JobLedger.GENERATING,current);
                return;
            }
            throw failure;
        }finally{work.call=null;media.clearJobParts(id,false);}
        resumeJob(id,work,trustedInitialDue);
    }
    private static boolean longPollDelay(long delay){
        return delay>ReadRetry.MAX_AUTOMATIC_WAIT&&delay<=ReadRetry.MAX_TRUSTED_POLL_WAIT;
    }
    private JSONObject checkpointReceipt(JSONObject receipt,ImageReply reply,String location,URI request,long start,long notBefore,long delay,boolean trustedDelay)throws Exception{
        JSONObject next=new JSONObject(receipt.toString()).put("requestMs",SystemClock.elapsedRealtime()-start);
        RemoteReply.checkpoint(next,reply,location,request);
        if(JobLedger.hasStatusUrl(next)){
            if(!next.has("confirmedAt"))next.put("confirmedAt",System.currentTimeMillis());
            if(notBefore>0)setRetryDelay(next,notBefore,delay,trustedDelay);
        }
        String phase=receipt.getString("phase");
        if(JobLedger.REMOTE.equals(phase)&&Objects.equals(receipt.optString("statusUrl"),next.optString("statusUrl"))
                &&receipt.optLong("confirmedAt")==next.optLong("confirmedAt")
                &&receipt.optLong("retryNotBefore")==next.optLong("retryNotBefore")
                &&receipt.optLong(ReadRetry.TRUSTED_POLL_NOT_BEFORE)==next.optLong(ReadRetry.TRUSTED_POLL_NOT_BEFORE))return receipt;
        return journal.transition(receipt.getString("id"),phase,next);
    }
    private void readJobReply(Response response,JSONObject receipt,boolean read,ImageReply reply)throws Exception{
        boolean async=response.code()==202;
        checkCompleteResponse(response);
        if(response.body()==null)throw JobFailure.noResponse(JobFailure.NO_REPLY);
        File part=media.jobStage(receipt.getString("id"),".part");
        // Classification of response-stream I/O doesn't replay a request. For POST it is
        // used only to distinguish a broken acknowledgement body from corrupt JSON.
        try(InputStream in=ReadRetry.responseStream(response.body().byteStream())){
            if(!async&&response.header("Content-Type","").toLowerCase(Locale.ROOT).startsWith("image/")){
                try(OutputStream out=new FileOutputStream(part)){MediaFiles.copy(in,out,MediaFiles.RESULT);}
                if(part.length()==0)throw JobFailure.noResponse(JobFailure.NO_REPLY);
                reply.file=true;return;
            }
            try{reply.parseInto(in,part,receipt.optString("remoteId",null),async,async?65536:60L*1024*1024);}
            catch(com.fasterxml.jackson.core.io.JsonEOFException incomplete){
                if(read)throw new ReadRetry.Temporary(0,incomplete);
                throw incomplete;
            }catch(com.fasterxml.jackson.core.JsonProcessingException malformed){
                if(read)throw JobFailure.noResponse("服务商返回的数据无法识别。");
                throw malformed;
            }
        }
    }
    private void commitReply(JSONObject receipt,ImageReply reply,long downloadMs)throws Exception{
        String id=receipt.getString("id"),phase=receipt.getString("phase");
        JSONObject next=new JSONObject(receipt.toString()).put("downloadMs",downloadMs);
        JobFailure.clear(next);next.remove("autoBlocked");clearRetryDelay(next);
        if(reply.file){
            media.commitJobStage(id);
            journal.transition(id,phase,next.put("phase",JobLedger.LOCAL));
        }else{
            Gateway.secure(reply.url,true);
            if(receipt.has("expiredUrlHash")&&receipt.getString("expiredUrlHash").equals(ImageLinkExpiry.fingerprint(reply.url)))
                throw new IOException("查单仍返回同一个失效原图链接，可稍后手动查单，不会重新生成。");
            journal.transition(id,phase,next.put("phase",JobLedger.DOWNLOADING).put("url",reply.url));
        }
    }
    void resumeJob(String id,StudioJobs.Work work)throws Exception{resumeJob(id,work,0);}
    private void resumeJob(String id,StudioJobs.Work work,long trustedInitialDue)throws Exception{
        try{
            JSONObject receipt=journal.job(id);
            if(receipt==null)return;
            if(media.hasJobMedia(id)&&!JobLedger.LOCAL.equals(receipt.optString("phase"))){
                JSONObject local=new JSONObject(receipt.toString()).put("phase",JobLedger.LOCAL);
                clearRetryDelay(local);
                receipt=journal.transition(id,receipt.optString("phase"),local);
            }
            // A persisted, unfinished refresh still counts as this claim's one refresh window.
            boolean refreshed=JobLedger.REMOTE.equals(receipt.optString("phase"))&&receipt.has("expiredUrlHash");
            while(receipt!=null){
                String phase=receipt.optString("phase");
                if(JobLedger.REMOTE.equals(phase)&&JobLedger.hasStatusUrl(receipt)){
                    long due=receipt.optLong("retryNotBefore"),wait=due-System.currentTimeMillis();
                    if(wait>0){
                        if(due==trustedInitialDue&&!receipt.has(ReadRetry.LONG_RETRY_NOT_BEFORE))waitPending(work,wait,POLL_BUDGET);
                        else ReadRetry.waitBeforeNext(pause,wait,POLL_BUDGET,POLL_LATER);
                    }
                    trustedInitialDue=0;
                    pollJob(receipt,work);receipt=journal.job(id);
                }else if(JobLedger.DOWNLOADING.equals(phase)){
                    try{downloadJob(receipt,work);receipt=journal.job(id);}
                    catch(ImageLinkExpiry.Expired expired){
                        if(!JobLedger.hasStatusUrl(receipt))throw expired;
                        JSONObject recheck=new JSONObject(receipt.toString()).put("phase",JobLedger.REMOTE)
                                .put("expiredUrlHash",ImageLinkExpiry.fingerprint(receipt.getString("url")));
                        recheck.remove("url");JobFailure.clear(recheck);recheck.remove("autoBlocked");
                        // Persist the safe GET path before looking up a replacement. Never re-enter sendJob.
                        receipt=journal.transition(id,phase,recheck);
                        if(refreshed)throw new IOException("原图链接再次失效，可稍后手动查单，不会重新生成。");
                        refreshed=true;
                    }
                }else{
                    if(JobLedger.LOCAL.equals(phase))journal.finishJob(media.acceptJob(id),receipt,receipt.optLong("downloadMs"));
                    return;
                }
            }
        }finally{work.call=null;media.clearJobParts(id,false);}
    }
    private static void clearRetryDelay(JSONObject row){
        row.remove("retryNotBefore");row.remove(ReadRetry.LONG_RETRY_NOT_BEFORE);row.remove(ReadRetry.TRUSTED_POLL_NOT_BEFORE);
    }
    private static void setRetryDelay(JSONObject row,long until,long delay,boolean trusted)throws JSONException{
        clearRetryDelay(row);
        row.put("retryNotBefore",until);
        if(delay>ReadRetry.MAX_AUTOMATIC_WAIT)row.put(ReadRetry.LONG_RETRY_NOT_BEFORE,until);
        if(trusted)row.put(ReadRetry.TRUSTED_POLL_NOT_BEFORE,until);
    }
    private void checkpointDelay(JSONObject receipt,long delay,boolean trusted)throws Exception{
        if(delay<=0)return;
        long until=ReadRetry.after(delay);
        if(until<=receipt.optLong("retryNotBefore"))return;
        JSONObject next=new JSONObject(receipt.toString());
        setRetryDelay(next,until,delay,trusted);
        journal.transition(receipt.getString("id"),receipt.getString("phase"),next);
        setRetryDelay(receipt,until,delay,trusted);
    }
    private void waitPending(StudioJobs.Work work,long delay,long remaining)throws IOException{
        if(delay>0&&delay<=ReadRetry.MAX_AUTOMATIC_WAIT&&delay<remaining){
            try(StudioJobs.PollWait ignored=work.keepTrustedPollAwake(delay)){
                ReadRetry.waitBeforeNext(pause,delay,remaining,POLL_LATER);
            }
        }else ReadRetry.waitBeforeNext(pause,delay,remaining,POLL_LATER);
    }
    private void pollJob(JSONObject receipt,StudioJobs.Work work)throws Exception{
        String url=receipt.getString("statusUrl"),origin=receipt.getString("origin");
        URI uri=Gateway.secure(url,true);
        if(!origin.equals(Gateway.origin(uri)))throw new IOException("任务状态地址不是原通道");
        String id=receipt.getString("id");
        long started=SystemClock.elapsedRealtime();
        int failures=0;
        for(int i=0;i<180;i++){
            long left=remaining(started,POLL_BUDGET);
            if(left<1)break;
            Request req=builder(url,receipt.getString("provider"),origin,receipt.getString("auth"),true).get().build();
            long delay=5000L;
            long timeout=Math.min(left,45_000L);
            try(TransferWakeLock hold=work.keepTransferAwake(timeout);Response r=jobCall(req,timeout,work)){
                JobFailure.Secrets secrets=diagnosticSecrets(req,receipt);
                checkJobRead(r,secrets);
                ImageReply reply=new ImageReply();readJobReply(r,receipt,true,reply);
                JobFailure failure=reply.failure(secrets,true);
                if(failure!=null)throw failure;
                boolean pending=r.code()==202||reply.pending();
                if(!pending){
                    if(reply.file||reply.url!=null){commitReply(receipt,reply,SystemClock.elapsedRealtime()-started);return;}
                    throw JobFailure.noResponse("服务商未返回这笔任务的图片或待处理状态");
                }
                if(reply.file)media.clearJobParts(id,false); // A pending envelope is not permission to adopt a result.
                long retryAfter=ReadRetry.retryAfter(r.header("Retry-After"),System.currentTimeMillis());
                checkpointDelay(receipt,retryAfter,longPollDelay(retryAfter)&&JobLedger.hasStatusUrl(receipt));
                delay=Math.max(delay,retryAfter);
                failures=0;
            }catch(ReadRetry.Temporary temporary){
                media.clearJobParts(id,false);
                checkpointDelay(receipt,temporary.retryAfter,false);
                ReadRetry.waitTemporary(pause,temporary,++failures,remaining(started,POLL_BUDGET),POLL_LATER);
                continue;
            }finally{work.call=null;}
            waitPending(work,delay,remaining(started,POLL_BUDGET));
        }
        throw new ReadRetry.Deferred(POLL_LATER);
    }
    private void downloadJob(JSONObject receipt,StudioJobs.Work work)throws Exception{
        String id=receipt.getString("id");
        long start=SystemClock.elapsedRealtime();
        for(int failures=0;;){
            if(remaining(start,DOWNLOAD_BUDGET)<1)throw new ReadRetry.Deferred(DOWNLOAD_LATER);
            try{downloadAttempt(receipt,work,start);return;}
            catch(ReadRetry.Temporary temporary){
                media.clearJobParts(id,false);
                checkpointDelay(receipt,temporary.retryAfter,false);
                ReadRetry.waitTemporary(pause,temporary,++failures,remaining(start,DOWNLOAD_BUDGET),DOWNLOAD_LATER);
            }
        }
    }
    private void downloadAttempt(JSONObject receipt,StudioJobs.Work work,long start)throws Exception{
        String id=receipt.getString("id"),url=receipt.getString("url"),origin=receipt.getString("origin");
        File part=media.jobStage(id,".part");
        for(int hop=0;hop<=5;hop++){
            long left=remaining(start,DOWNLOAD_BUDGET);
            if(left<1)throw new ReadRetry.Deferred(DOWNLOAD_LATER);
            URI target=Gateway.secure(url,true);
            String auth=Gateway.authenticateImage(target,origin,hop)?receipt.getString("auth"):"none";
            Request req=builder(url,receipt.getString("provider"),origin,auth,true).get().build();
            long timeout=Math.min(left,120_000L);
            try(TransferWakeLock hold=work.keepTransferAwake(timeout);Response r=jobCall(req,timeout,work)){
                if(r.isRedirect()){
                    String location=r.header("Location");
                    if(location==null||location.isEmpty()||hop==5)throw new IOException("图片跳转无效或次数超限");
                    try{url=target.resolve(location).toString();}catch(IllegalArgumentException invalid){throw new IOException("图片跳转地址无效");}
                    continue;
                }
                if(JobLedger.hasStatusUrl(receipt)&&ImageLinkExpiry.matches(r))throw new ImageLinkExpiry.Expired();
                checkJobRead(r,diagnosticSecrets(req,receipt));
                checkCompleteResponse(r);
                if(r.body()==null||r.body().contentLength()>MediaFiles.RESULT)throw new IOException("返回图片为空或超过 40 MB");
                try(InputStream in=ReadRetry.responseStream(r.body().byteStream());OutputStream out=new FileOutputStream(part)){
                    MediaFiles.copy(in,out,MediaFiles.RESULT);
                }
                ImageReply reply=new ImageReply();reply.file=true;
                commitReply(receipt,reply,SystemClock.elapsedRealtime()-start);
                return;
            }finally{work.call=null;}
        }
    }
    private static void checkCompleteResponse(Response response)throws IOException{
        // No range was requested: a 206 or Content-Range must not commit a fragment.
        if(response.code()==206||response.header("Content-Range")!=null)
            throw new IOException("服务商只返回了部分数据，未保存为原图。");
    }
    synchronized JSONObject generate(JSONObject plan,JSONObject meta)throws Exception{return dispatch(plan,meta,null);}
    synchronized JSONObject generateQueued(JSONObject plan,JSONObject meta,String ticket)throws Exception{
        JSONObject snapshot=journal.waiting.prepare(ticket,plan);
        // Receipt text and lineage come from the frozen snapshot, not caller-supplied metadata.
        return dispatch(plan,WaitingOrders.receiptMeta(snapshot,plan),ticket);
    }
    private JSONObject dispatch(JSONObject plan,JSONObject meta,String ticket)throws Exception{
        if(journal.pending()!=null)throw new IllegalStateException("还有一笔未结束的请求，请先处理取回记录");
        String origin=plan.getString("credentialOrigin"),provider=Gateway.provider(plan.getString("provider")),auth=plan.getString("auth");
        Request req=builder(plan.getString("url"),provider,origin,auth,false).post(body(plan)).build();
        long start=SystemClock.elapsedRealtime();
        JSONObject receipt=new JSONObject().put("id",ticket==null?UUID.randomUUID().toString():ticket).put("phase","generating")
                .put("origin",origin).put("auth",auth).put("provider",provider)
                .put("meta",Journal.generationMeta(meta,provider)).put("startedAt",System.currentTimeMillis());
        File tmp=media.part();
        // No network call is allowed before a successful durable claim. If cancellation wins,
        // this throws without a POST; after claim only receipt retrieval is possible.
        try{if(ticket==null)journal.begin(receipt);else journal.waiting.claim(ticket,receipt);}catch(Exception e){tmp.delete();throw e;}
        try(Response r=call(req,300000)){
            if(!r.isSuccessful()){if(r.code()>=400&&r.code()<500&&r.code()!=408)journal.clear();throw status(r.code());}
            if(r.body()==null)throw new IOException("服务商返回空响应");String type=r.header("Content-Type","").toLowerCase(Locale.ROOT);String url=null;
            try(InputStream in=r.body().byteStream()){if(type.startsWith("image/")){try(OutputStream out=new FileOutputStream(tmp)){MediaFiles.copy(in,out,MediaFiles.RESULT);}}else url=ImageReply.read(in,tmp);}
            receipt.put("requestMs",SystemClock.elapsedRealtime()-start);
            if(url!=null){Gateway.secure(url,true);receipt.put("phase","download").put("url",url);journal.pending(receipt);return new JSONObject().put("status","download");}
            JSONObject m=media.accept(tmp,true);return new JSONObject().put("status","ready").put("item",journal.finish(m,receipt,0));
        }catch(Exception e){JSONObject current=journal.pending();if(current!=null&&"generating".equals(current.optString("phase"))){current.put("phase","unknown").put("requestMs",SystemClock.elapsedRealtime()-start);journal.pending(current);}throw e;}finally{tmp.delete();}
    }
    synchronized JSONObject retrieve()throws Exception{
        JSONObject receipt=journal.pending();
        if(receipt==null||!"download".equals(receipt.optString("phase")))throw new IllegalStateException("没有可重试的下载链接");
        String url=receipt.getString("url"),origin=receipt.getString("origin"),provider=receipt.getString("provider"),auth=receipt.getString("auth");
        File tmp=media.part();long start=SystemClock.elapsedRealtime();
        try{
            for(int hop=0;hop<=5;hop++){
                long left=120000-(SystemClock.elapsedRealtime()-start);
                if(left<1)throw new IOException("取回超时，可仅重试下载");
                URI target=Gateway.secure(url,true);
                // Only the directly returned HTTPS URL can receive same-origin credentials.
                Request req=builder(url,provider,origin,Gateway.authenticateImage(target,origin,hop)?auth:"none",true).get().build();
                try(Response r=call(req,left)){
                    if(r.isRedirect()){
                        String location=r.header("Location");
                        if(location==null||location.isEmpty()||hop==5)throw new IOException("图片跳转无效或次数超限");
                        try{url=target.resolve(location).toString();}catch(IllegalArgumentException e){throw new IOException("图片跳转地址无效");}
                        continue;
                    }
                    if(!r.isSuccessful())throw status(r.code());
                    if(r.body()==null||r.body().contentLength()>MediaFiles.RESULT)throw new IOException("返回图片为空或超过 40 MB");
                    try(InputStream in=r.body().byteStream();OutputStream out=new FileOutputStream(tmp)){MediaFiles.copy(in,out,MediaFiles.RESULT);}
                    JSONObject m=media.accept(tmp,true);
                    return journal.finish(m,receipt,SystemClock.elapsedRealtime()-start);
                }
            }
            throw new IOException("无法取回图片");
        }finally{tmp.delete();}
    }
}
