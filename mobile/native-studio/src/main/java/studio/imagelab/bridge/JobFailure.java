package studio.imagelab.bridge;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import java.io.IOException;
import java.net.URLDecoder;
import java.util.Locale;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

/** Only bounded, selected and sanitized fields may enter the durable job ledger. */
final class JobFailure extends IOException {
    static final String HTTP="upstream_http", RESPONSE="upstream_response", TASK="upstream_task",
            NO_RESPONSE="no_response", LOCAL="local";
    static final String NO_REPLY="没有收到服务商的有效响应。";
    private static final int FIELD_LIMIT=2048, DISPLAY_LIMIT=220;
    private static final Pattern URL=Pattern.compile("(?i)(?:(?:[a-z][a-z0-9+.-]*:)?//|www\\.)[^\\s<>\\\"'，。；、]+|/[^\\s<>\\\"'，。；、]*\\?[^\\s<>\\\"'，。；、]+");
    private static final Pattern DATA=Pattern.compile("(?i)\\bdata:[^\\s,<>]{0,100},[^\\s<>\\\"'，。；、]+|\\bbase64\\s*[,=:]\\s*[^\\s<>\\\"'，。；、]+");
    private static final Pattern MARKUP=Pattern.compile("(?is)<[^>]*>|&(?:lt|gt|#0*60|#x0*3c);|<!|<[/!?a-z]");
    private static final Pattern STRUCTURE=Pattern.compile("(?i)[{}]|\\[\\s*[\\[\\\"0-9]|\\b(?:request[ _-]*(?:body|payload|headers)|payload|prompt|b64_json|inline[ _-]*data|content-disposition)\\s*[:=]|(?:请求体|请求正文|提示词|授权头)\\s*[:：=]");
    private static final Pattern LABEL=Pattern.compile("(?i)\\b(?:proxy[-_ ]authorization|authorization|cookie|x[-_ ]goog[-_ ]api[-_ ]key|(?:x[-_ ])?api[-_ ]?key|(?:access|refresh|id|session)[-_ ]?token|token|secret|password|signature|sig)\\b[\\\"']?\\s*[:=：]\\s*(?:\\\"[^\\\"]*\\\"|'[^']*'|[^\\s,;，；<>]+)|(?:密钥|令牌|签名)\\s*[:=：]\\s*[^\\s,;，；<>]+");
    private static final Pattern AUTH=Pattern.compile("(?i)\\b(?:Bearer|Basic)\\s+[A-Za-z0-9_+./=~-]+");
    private static final Pattern CREDENTIAL=Pattern.compile("(?i)\\b(?:sk[-_]|xai-|AIza|gh[pousr]_|github_pat_|AKIA|ASIA)[A-Za-z0-9_+./=~-]{5,}|\\beyJ[A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+){1,2}|[A-Za-z0-9_+/-]{32,}={0,2}|(?:iVBORw0KGgo|/9j/|R0lGOD|UklGR)[A-Za-z0-9+/=]*");
    private static final Pattern CODE=Pattern.compile("[A-Za-z0-9][A-Za-z0-9._-]{0,63}");
    private static final Pattern SPACES=Pattern.compile("[\\s\\p{Z}]+");
    private static final Pattern CONTROLS=Pattern.compile("[\\p{Cntrl}\\p{Cf}]");
    private static final String MASK="…";

    final String source, reason, code;
    final boolean definite;
    private JobFailure(String source,String reason,String code,boolean definite){
        super(reason);this.source=source;this.reason=reason;this.code=code;this.definite=definite;
    }
    static JobFailure noResponse(String known){return new JobFailure(NO_RESPONSE,known,"",false);}
    static JobFailure local(String known){return new JobFailure(LOCAL,known,"",false);}
    static JobFailure http(int status,Fields fields,Secrets secrets,boolean definite){
        String message=fields.message(secrets), businessCode=fields.code(secrets), httpCode=String.valueOf(status);
        boolean hasBusinessCode=!businessCode.isEmpty()&&!httpCode.equals(businessCode)&&!successCode(businessCode,true);
        if(message.isEmpty())message="未提供可安全显示的错误原因。";
        if(hasBusinessCode&&!message.contains(businessCode))message+="（业务码："+businessCode+"）";
        return new JobFailure(HTTP,"服务商 HTTP "+status+"："+message,httpCode,definite);
    }
    static JobFailure response(Fields fields,Secrets secrets,boolean terminal){
        String message=fields.message(secrets), code=fields.code(secrets);
        if(message.isEmpty())message=terminal?"服务商确认原任务已失败或取消，未提供可安全显示的原因。":"服务商返回了明确的错误，未提供可安全显示的原因。";
        return new JobFailure(terminal?TASK:RESPONSE,message,code,true);
    }
    void put(JSONObject row,String legacy)throws JSONException{
        row.put("errorSource",source).put("errorReason",reason).put("errorCode",code).put("error",legacy);
    }
    static void clear(JSONObject row){
        row.remove("error");row.remove("errorSource");row.remove("errorReason");row.remove("errorCode");
    }
    static void view(JSONObject row,JSONObject view)throws JSONException{
        String source=row.optString("errorSource","");
        if(!HTTP.equals(source)&&!RESPONSE.equals(source)&&!TASK.equals(source)&&!NO_RESPONSE.equals(source)&&!LOCAL.equals(source))source="";
        view.put("errorSource",source).put("errorReason",source.isEmpty()?"":row.optString("errorReason",""))
                .put("errorCode",source.isEmpty()?"":row.optString("errorCode",""));
        // Old releases stored a single optional error. Preserve safe text, not legacy payloads.
        Object legacy=row.opt("error");
        if(legacy instanceof String){
            String safe=clean((String)legacy,Secrets.NONE,DISPLAY_LIMIT+90);
            if(!safe.isEmpty())view.put("error",safe);
        }
    }

    /** The actual wire credential and original prompt are compared, never saved in diagnostics. */
    static final class Secrets {
        static final Secrets NONE=new Secrets(null,null);
        final String key,prompt;
        Secrets(String key,String prompt){this.key=key;this.prompt=prompt;}
    }
    static String clean(String text,Secrets secrets,int max){
        if(text==null||text.length()>FIELD_LIMIT||MARKUP.matcher(text).find()||STRUCTURE.matcher(text).find()
                ||text.indexOf('\uFFFD')>=0||CONTROLS.matcher(text).replaceAll("").trim().isEmpty())return "";
        // Discard URL-encoded markup, bodies and credentials instead of returning an encoded echo.
        if(text.indexOf('%')>=0)try{
            String decoded=URLDecoder.decode(text,"UTF-8");
            if(!decoded.equals(text)&&(MARKUP.matcher(decoded).find()||STRUCTURE.matcher(decoded).find()
                    ||URL.matcher(decoded).find()||DATA.matcher(decoded).find()||AUTH.matcher(decoded).find()
                    ||LABEL.matcher(decoded).find()||CREDENTIAL.matcher(decoded).find()||contains(decoded,secrets.key)||contains(decoded,secrets.prompt)))return "";
        }catch(IllegalArgumentException ignored){/* A literal percent is normal in error text. */}
        catch(java.io.UnsupportedEncodingException impossible){return "";}
        String safe=text;
        if(contains(safe,secrets.key))safe=safe.replace(secrets.key,MASK);
        if(contains(safe,secrets.prompt))safe=safe.replace(secrets.prompt,MASK);
        safe=URL.matcher(safe).replaceAll(MASK);
        safe=DATA.matcher(safe).replaceAll(MASK);
        safe=AUTH.matcher(safe).replaceAll(MASK);
        safe=LABEL.matcher(safe).replaceAll(MASK);
        safe=CREDENTIAL.matcher(safe).replaceAll(MASK);
        safe=SPACES.matcher(CONTROLS.matcher(safe).replaceAll(" ")).replaceAll(" ").trim();
        if(safe.codePoints().noneMatch(Character::isLetterOrDigit))return "";
        if(safe.length()<=max)return safe;
        int end=max-1;
        if(Character.isHighSurrogate(safe.charAt(end-1)))--end;
        return safe.substring(0,end)+MASK;
    }
    private static boolean contains(String value,String part){return part!=null&&!part.isEmpty()&&value.contains(part);}

    static String scalar(JsonParser p)throws IOException{
        JsonToken t=p.currentToken();
        if(t!=JsonToken.VALUE_STRING&&t!=JsonToken.VALUE_NUMBER_INT){p.skipChildren();return "";}
        return p.getTextLength()<=FIELD_LIMIT?p.getText():"";
    }
    static boolean successCode(String value,boolean accepted){
        return value.trim().matches("(?i)0+|200|ok|success|succeeded|")||accepted&&"202".equals(value.trim());
    }
    static final class Fields {
        // Never copy arbitrary JSON or inspect details arrays (they commonly echo request data).
        String message, reason, code, status;
        boolean signaled,emptyObject;
        Fields[] alternates=new Fields[0];
        void field(JsonParser p,String name)throws IOException{
            switch(name){
            case "code":case "status_code":case "error_code":case "errorCode":code=first(code,scalar(p));return;
            case "message":case "msg":case "status_msg":case "error_message":case "errorMessage":
                message=first(message,scalar(p));return;
            case "reason":case "failure_reason":case "fail_reason":case "failed_reason":case "error_reason":
            case "failureReason":case "failReason":case "status_message":case "statusMessage":
                reason=first(reason,scalar(p));return;
            case "status":status=first(status,scalar(p));return;
            default:p.skipChildren();
            }
        }
        void error(JsonParser p)throws IOException{
            JsonToken token=p.currentToken();
            if(token==JsonToken.VALUE_NULL||token==JsonToken.VALUE_FALSE)return;
            if(token==JsonToken.VALUE_TRUE){signaled=true;return;}
            if(token!=JsonToken.START_OBJECT){
                boolean oversized=token==JsonToken.VALUE_STRING&&p.getTextLength()>FIELD_LIMIT;
                String value=scalar(p);
                if(oversized||meaningful(value)){signaled=true;message=first(message,value);}
                return;
            }
            Fields received=new Fields();
            while(p.nextToken()!=JsonToken.END_OBJECT){
                if(p.currentToken()!=JsonToken.FIELD_NAME)throw new IOException("错误字段不完整");
                String name=p.currentName();
                if(p.nextToken()==null)throw new IOException("错误字段不完整");
                received.field(p,name);
            }
            if(meaningful(received.message)||meaningful(received.reason)||meaningful(received.code)||meaningful(received.status)){
                signaled=true;
                if(meaningful(received.message))message=first(message,received.message);
                if(meaningful(received.reason))reason=first(reason,received.reason);
                if(meaningful(received.code))code=first(code,received.code);
                if(meaningful(received.status))status=first(status,received.status);
            }else emptyObject=true;
        }
        private static boolean meaningful(String value){
            return value!=null&&!successCode(value,true)&&!"false".equalsIgnoreCase(value.trim());
        }
        String message(Secrets secrets){
            String value=first(clean(message,secrets,DISPLAY_LIMIT),clean(reason,secrets,DISPLAY_LIMIT));
            for(Fields other:alternates)if(value.isEmpty())value=other.message(secrets);
            return value;
        }
        String code(Secrets secrets){
            String value=safeCode(code,secrets);
            for(Fields other:alternates)if(value.isEmpty())value=other.code(secrets);
            return value.isEmpty()?safeCode(status,secrets):value;
        }
        private static String safeCode(String raw,Secrets secrets){
            return raw!=null&&CODE.matcher(raw.trim()).matches()&&raw.trim().equals(clean(raw,secrets,64))?raw.trim():"";
        }
        private static String first(String first,String next){return first==null||first.trim().isEmpty()?next:first;}
    }
}
