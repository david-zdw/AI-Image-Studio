package studio.imagelab.bridge;

import com.fasterxml.jackson.core.*;
import java.io.*;
import java.util.*;

/** The common b64_json / Gemini inlineData path decodes from the JSON stream straight to disk. */
final class ImageReply {
    static final int MAX=40*1024*1024;
    static final JsonFactory JSON=JsonFactory.builder().streamReadConstraints(StreamReadConstraints.builder().maxNestingDepth(64).maxStringLength(57*1024*1024).build()).build();
    static class Limited extends FilterInputStream {long left;Limited(InputStream in,long max){super(in);left=max;} public int read()throws IOException{int b=super.read();if(b>=0&&--left<0)throw new IOException("响应超过大小上限");return b;}public int read(byte[] b,int o,int n)throws IOException{int r=super.read(b,o,n);if(r>0&&(left-=r)<0)throw new IOException("响应超过大小上限");return r;}}
    static class Out extends FilterOutputStream {long wrote;Out(OutputStream out){super(out);}public void write(byte[] b,int o,int n)throws IOException{if((wrote+=n)>MAX)throw new IOException("单张结果超过 40 MB");out.write(b,o,n);}public void write(int b)throws IOException{if(++wrote>MAX)throw new IOException("单张结果超过 40 MB");out.write(b);}}
    private static final Set<String> URLS=new HashSet<>(Arrays.asList("url","image_url","imageUrl","output_url","outputUrl","fileUri","file_uri"));
    private static final Set<String> BIN=new HashSet<>(Arrays.asList("b64_json","base64","image_base64"));
    private static final Set<String> SHAPES=new HashSet<>(Arrays.asList("","data","image","images","result","results","output","outputs","candidates","content","parts","inlineData","inline_data","fileData","file_data","image_url","base_resp","response","artifacts"));
    private static final Set<String> JOB_IDS=new HashSet<>(Arrays.asList("job_id","jobId","task_id","taskId"));
    private static final Set<String> STATUS_URLS=new HashSet<>(Arrays.asList("status_url","statusUrl","poll_url","pollUrl"));
    private static final Set<String> ERROR_FIELDS=new HashSet<>(Arrays.asList("code","status_code","error_code","errorCode","message","msg","status_msg","error_message","errorMessage","reason","failure_reason","fail_reason","failed_reason","error_reason","failureReason","failReason","status_message","statusMessage"));
    @FunctionalInterface interface Acknowledgement {void save(ImageReply reply)throws IOException;}
    Acknowledgement acknowledgement;
    String url,jobId,statusUrl;
    boolean file;
    private int entries;
    private String expectedJobId;
    private boolean acceptedEnvelope, pendingState, terminalState, geminiBlocked;
    private final JobFailure.Fields error=new JobFailure.Fields(), root=new JobFailure.Fields(), nested=new JobFailure.Fields(), gemini=new JobFailure.Fields();
    boolean pending(){return pendingState&&!terminalState;}
    private void readJobState(String value){
        switch(value.trim().toLowerCase(Locale.ROOT)){
        case "queued":case "pending":case "running":case "processing":case "in_progress":case "in-progress":
        case "in_queue":case "submitted":case "accepted":case "starting":case "not_started": pendingState=true;break;
        case "failed":case "failure":case "error":case "cancelled":case "canceled":case "rejected":case "expired": terminalState=true;error.status=value.trim();break;
        default:break;
        }
    }
    static String read(InputStream input,File dest)throws IOException{
        ImageReply reply=parse(input,dest,null,false);
        JobFailure failure=reply.failure(JobFailure.Secrets.NONE,false);
        if(failure!=null)throw failure;
        if(reply.file)return null;
        if(reply.url!=null)return reply.url;
        throw new IOException("服务商未返回可取回的图片；请检查模型或内容审核状态");
    }
    static ImageReply parse(InputStream input,File dest,String jobId,boolean allowEmpty)throws IOException{
        ImageReply r=new ImageReply();
        r.parseInto(input,dest,jobId,allowEmpty,60L*1024*1024);
        return r;
    }
    void parseInto(InputStream input,File dest,String expectedId,boolean allowEmpty,long limit)throws IOException{
        expectedJobId=expectedId;acceptedEnvelope=allowEmpty;
        try(JsonParser p=JSON.createParser(new Limited(input,limit))){
            if(p.nextToken()==null){if(allowEmpty)return;throw JobFailure.noResponse(JobFailure.NO_REPLY);}
            walk(p,"","",dest,0);
            if(p.nextToken()!=null)throw new IOException("网关返回了不完整的图片响应");
        }
    }
    boolean hasAcceptedId(){
        return jobId!=null&&!terminalState&&!error.signaled&&!root.signaled&&!nested.signaled&&!geminiBlocked;
    }
    static JobFailure httpFailure(byte[] body,int status,JobFailure.Secrets secrets,boolean definite){
        ImageReply r=new ImageReply();
        // A proxy HTML page, plain text body, oversized or malformed JSON is never shown verbatim.
        try(JsonParser p=JSON.createParser(body)){
            if(p.nextToken()==JsonToken.START_OBJECT){
                r.walk(p,"","",null,0);
                if(p.nextToken()==null)return JobFailure.http(status,r.fields(),secrets,definite);
            }
        }catch(IOException invalid){/* The HTTP status itself was still received. */}
        return JobFailure.http(status,new JobFailure.Fields(),secrets,definite);
    }
    private JobFailure.Fields fields(){
        JobFailure.Fields f=new JobFailure.Fields();
        f.message=error.message;f.reason=error.reason;f.code=error.code;f.status=error.status;
        // Keep searching safe allowlisted fields when a preferred value is empty or unsafe.
        f.alternates=new JobFailure.Fields[]{nested,root};
        return f;
    }
    JobFailure failure(JobFailure.Secrets secrets,boolean read){
        if(terminalState||error.signaled||root.signaled||nested.signaled
                ||error.emptyObject&&!file&&url==null&&jobId==null&&!pending())
            return JobFailure.response(fields(),secrets,read&&terminalState);
        if(geminiBlocked&&!file&&url==null&&jobId==null)return JobFailure.response(gemini,secrets,false);
        return null;
    }
    private boolean diagnostic(JsonParser p,String k,String key,int depth)throws IOException{
        boolean top=depth==0, data=depth==1&&"data".equals(key), base=depth==1&&"base_resp".equals(key),
                response=depth==1&&"response".equals(key);
        if(top||data||base||response){
            if("error".equals(k)){error.error(p);return true;}
            if("success".equals(k)&&p.currentToken()==JsonToken.VALUE_FALSE){error.signaled=true;return true;}
            if((top||data)&&("state".equals(k)||"status".equals(k))){
                readJobState(JobFailure.scalar(p));return true;
            }
            if(ERROR_FIELDS.contains(k)){
                JobFailure.Fields f=top?root:nested;
                f.field(p,k);
                if((top&&("code".equals(k)||"status_code".equals(k)||"error_code".equals(k)||"errorCode".equals(k))
                        ||base&&"status_code".equals(k))&&f.code!=null&&!JobFailure.successCode(f.code,acceptedEnvelope))f.signaled=true;
                return true;
            }
        }
        if(top&&(k.equals("promptFeedback")||k.equals("prompt_feedback"))){
            if(p.currentToken()==JsonToken.START_OBJECT){
                while(p.nextToken()!=JsonToken.END_OBJECT){
                    if(p.currentToken()!=JsonToken.FIELD_NAME)throw new IOException("响应结构不完整");
                    String name=p.currentName();if(p.nextToken()==null)throw new IOException("响应不完整");
                    if(name.equals("blockReason")||name.equals("block_reason"))readGeminiBlock(JobFailure.scalar(p),false);
                    else if(name.equals("blockReasonMessage")||name.equals("block_reason_message"))gemini.field(p,"message");
                    else p.skipChildren();
                }
            }else p.skipChildren();
            return true;
        }
        if(depth==2&&"candidates".equals(key)&&(k.equals("finishReason")||k.equals("finishMessage"))){
            if(k.equals("finishReason"))readGeminiBlock(JobFailure.scalar(p),true);else gemini.field(p,"message");
            return true;
        }
        return false;
    }
    private void readGeminiBlock(String reason,boolean candidate){
        switch(reason){
        case "SAFETY":case "BLOCKLIST":case "PROHIBITED_CONTENT":case "SPII":case "IMAGE_SAFETY":
        case "IMAGE_PROHIBITED_CONTENT":case "IMAGE_RECITATION":case "RECITATION":case "MODEL_ARMOR":
            geminiBlocked=true;gemini.code=reason;break;
        case "OTHER":if(!candidate){geminiBlocked=true;gemini.code=reason;}break;
        default:break;
        }
    }
    private void walk(JsonParser p,String key,String parent,File dest,int depth)throws IOException{
        if(depth>45||++entries>30000)throw new IOException("响应结构超出上限");
        JsonToken t=p.currentToken();
        if(t==JsonToken.START_OBJECT){while(p.nextToken()!=JsonToken.END_OBJECT){
            if(p.currentToken()!=JsonToken.FIELD_NAME)throw new IOException("响应结构不完整");
            String k=p.currentName();if(p.nextToken()==null)throw new IOException("响应不完整");
            if(diagnostic(p,k,key,depth))continue;
            if(dest==null){ // Non-2xx has no result to adopt and no receipt to checkpoint.
                if(depth==0&&(k.equals("data")||k.equals("base_resp")||k.equals("response")))walk(p,k,key,null,depth+1);else p.skipChildren();
            }else if(JOB_IDS.contains(k)&&(depth==0||depth==1&&"data".equals(key))){
                String id=p.currentToken()==JsonToken.VALUE_STRING&&p.getTextLength()<=120?p.getText():"";
                if(expectedJobId!=null&&!expectedJobId.equals(id)||jobId!=null&&!jobId.equals(id))throw new IOException("网关返回了其他任务的编号，未认领结果。");
                if(RemoteReply.validId(id)){jobId=id;if(acknowledgement!=null&&hasAcceptedId())acknowledgement.save(this);}else p.skipChildren();
            }else if(STATUS_URLS.contains(k)&&(depth==0||depth==1&&"data".equals(key))){
                if(p.currentToken()==JsonToken.VALUE_STRING){
                    String address=p.getText().trim();
                    if(!address.isEmpty()&&address.length()<=16384){
                        if(statusUrl!=null&&!statusUrl.equals(address))throw new IOException("网关返回了不一致的状态地址");
                        statusUrl=address;
                        if(acknowledgement!=null&&hasAcceptedId())acknowledgement.save(this);
                    }
                }else p.skipChildren();
            }else if(acceptedEnvelope&&"url".equals(k)&&(depth==0||depth==1&&"data".equals(key)))p.skipChildren(); // An untyped 202 URL might be a status endpoint, not an image.
            else if(URLS.contains(k)||BIN.contains(k)||SHAPES.contains(k))walk(p,k,key,dest,depth+1);else p.skipChildren();
        }return;}
        if(t==JsonToken.START_ARRAY){while(p.nextToken()!=JsonToken.END_ARRAY){if(p.currentToken()==null)throw new IOException("响应不完整");walk(p,key,parent,dest,depth+1);}return;}
        if(dest==null||t!=JsonToken.VALUE_STRING||file||terminalState||error.signaled||root.signaled||nested.signaled)return;
        if(BIN.contains(key)||key.equals("data")&&(parent.equals("inlineData")||parent.equals("inline_data"))){try(OutputStream out=new Out(new FileOutputStream(dest))){file=p.readBinaryValue(Base64Variants.MIME_NO_LINEFEEDS,out)>0;}return;}
        String s=p.getText().trim();if((URLS.contains(key)||SHAPES.contains(key))&&s.startsWith("https://")){if(s.length()<=16384&&url==null)url=s;return;}
        if(s.startsWith("data:image/")){int comma=s.indexOf(',');if(comma>=0&&comma<70&&s.substring(0,comma).endsWith(";base64"))s=s.substring(comma+1);else return;}
        else if(!(s.startsWith("iVBOR")||s.startsWith("/9j/")||s.startsWith("R0lGOD")||s.startsWith("UklGR")))return;
        try(OutputStream out=new Out(new FileOutputStream(dest))){StringBuilder chunk=new StringBuilder(65536);for(int i=0;i<s.length();i++){char ch=s.charAt(i);if(Character.isWhitespace(ch))continue;chunk.append(ch);if(chunk.length()==65536){out.write(Base64Variants.MIME.decode(chunk.toString()));chunk.setLength(0);}}if(chunk.length()>0)out.write(Base64Variants.MIME.decode(chunk.toString()));file=dest.length()>0;}
        catch(IllegalArgumentException e){throw new IOException("图片编码无效");}
    }
}
