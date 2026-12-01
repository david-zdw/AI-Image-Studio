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
    String url,jobId,statusUrl;
    boolean file;
    private boolean denied;private int entries;private String expectedJobId;
    private boolean acceptedEnvelope, pendingState;
    boolean terminalState;
    boolean pending(){return pendingState&&!terminalState;}
    private void readJobState(String value){
        switch(value.trim().toLowerCase(Locale.ROOT)){
        case "queued":case "pending":case "running":case "processing": pendingState=true;break;
        case "failed":case "failure":case "error":case "cancelled":case "canceled":case "rejected":case "expired": terminalState=true;break;
        default:break;
        }
    }
    static String read(InputStream input,File dest)throws IOException{
        ImageReply reply=parse(input,dest,null,false);
        if(reply.file)return null;
        if(reply.url!=null)return reply.url;
        throw new IOException("服务商未返回可取回的图片；请检查模型或内容审核状态");
    }
    static ImageReply parse(InputStream input,File dest,String jobId,boolean allowEmpty)throws IOException{
        ImageReply r=new ImageReply();r.expectedJobId=jobId;r.acceptedEnvelope=allowEmpty;
        try(JsonParser p=JSON.createParser(new Limited(input,60L*1024*1024))){
            if(p.nextToken()==null){if(allowEmpty)return r;throw new IOException("网关返回空响应");}
            r.walk(p,"","",dest,0);
            if(p.nextToken()!=null)throw new IOException("网关返回了不完整的图片响应");
        }
        if(r.denied)throw new IOException("服务商拒绝本次请求，请检查内容和参数；不会自动重发");
        return r;
    }
    private void walk(JsonParser p,String key,String parent,File dest,int depth)throws IOException{if(depth>45||++entries>30000)throw new IOException("响应结构超出上限");JsonToken t=p.currentToken();if(t==JsonToken.START_OBJECT){while(p.nextToken()!=JsonToken.END_OBJECT){if(p.currentToken()!=JsonToken.FIELD_NAME)throw new IOException("响应结构不完整");String k=p.currentName();if(p.nextToken()==null)throw new IOException("响应不完整");if(k.equals("error")&&depth==0&&p.currentToken()!=JsonToken.VALUE_NULL){denied=true;p.skipChildren();}else if((k.equals("code")&&depth==0||k.equals("status_code")&&"base_resp".equals(key))&&p.currentToken().isScalarValue()){String code=p.getValueAsString("");if(!(acceptedEnvelope&&"202".equals(code.trim()))&&!code.trim().matches("(?i)0+|200|ok|success|succeeded|"))denied=true;}
            else if(JOB_IDS.contains(k)&&(depth==0||depth==1&&"data".equals(key))){
                String id=p.currentToken()==JsonToken.VALUE_STRING?p.getText():"";
                if(expectedJobId!=null&&!expectedJobId.equals(id)||jobId!=null&&!jobId.equals(id))throw new IOException("网关返回了其他任务的编号，未认领结果。");
                if(RemoteReply.validId(id))jobId=id;else p.skipChildren();
            }else if(STATUS_URLS.contains(k)&&(depth==0||depth==1&&"data".equals(key))){
                if(p.currentToken()==JsonToken.VALUE_STRING){
                    String address=p.getText().trim();
                    if(!address.isEmpty()&&address.length()<=16384){
                        if(statusUrl!=null&&!statusUrl.equals(address))throw new IOException("网关返回了不一致的状态地址");
                        statusUrl=address;
                    }
                }else p.skipChildren();
            }else if(expectedJobId!=null&&("state".equals(k)||"status".equals(k))&&(depth==0||depth==1&&"data".equals(key))){
                if(p.currentToken()==JsonToken.VALUE_STRING)readJobState(p.getText());else p.skipChildren();
            }
            else if(acceptedEnvelope&&"url".equals(k)&&(depth==0||depth==1&&"data".equals(key)))p.skipChildren(); // An untyped 202 URL might be a status endpoint, not an image.
            else if(URLS.contains(k)||BIN.contains(k)||SHAPES.contains(k))walk(p,k,key,dest,depth+1);else p.skipChildren();}return;}
        if(t==JsonToken.START_ARRAY){while(p.nextToken()!=JsonToken.END_ARRAY){if(p.currentToken()==null)throw new IOException("响应不完整");walk(p,key,parent,dest,depth+1);}return;}
        if(t!=JsonToken.VALUE_STRING||file)return;
        if(BIN.contains(key)||key.equals("data")&&(parent.equals("inlineData")||parent.equals("inline_data"))){try(OutputStream out=new Out(new FileOutputStream(dest))){file=p.readBinaryValue(Base64Variants.MIME_NO_LINEFEEDS,out)>0;}return;}
        String s=p.getText().trim();if((URLS.contains(key)||SHAPES.contains(key))&&s.startsWith("https://")){if(s.length()<=16384&&url==null)url=s;return;}
        if(s.startsWith("data:image/")){int comma=s.indexOf(',');if(comma>=0&&comma<70&&s.substring(0,comma).endsWith(";base64"))s=s.substring(comma+1);else return;}
        else if(!(s.startsWith("iVBOR")||s.startsWith("/9j/")||s.startsWith("R0lGOD")||s.startsWith("UklGR")))return;
        try(OutputStream out=new Out(new FileOutputStream(dest))){StringBuilder chunk=new StringBuilder(65536);for(int i=0;i<s.length();i++){char ch=s.charAt(i);if(Character.isWhitespace(ch))continue;chunk.append(ch);if(chunk.length()==65536){out.write(Base64Variants.MIME.decode(chunk.toString()));chunk.setLength(0);}}if(chunk.length()>0)out.write(Base64Variants.MIME.decode(chunk.toString()));file=dest.length()>0;}
        catch(IllegalArgumentException e){throw new IOException("图片编码无效");}
    }
}
