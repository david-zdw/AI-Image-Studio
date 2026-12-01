package studio.imagelab.bridge;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import okhttp3.HttpUrl;
import okhttp3.Response;
import org.json.JSONException;
import org.json.JSONObject;

/** Recognizes expired result links, not arbitrary authorization or server errors. */
final class ImageLinkExpiry {
    static final class Expired extends IOException {
        Expired(){super("原图链接已失效，可尝试手动查单，不会重新生成。");}
    }
    private static final Pattern XML_CODE=Pattern.compile("<Code>\\s*([A-Za-z0-9_]{1,64})\\s*</Code>");
    private static final Pattern XML_MESSAGE=Pattern.compile("<Message>\\s*([^<]{1,180})</Message>");
    private static final long MAX_ERROR_BYTES=4096;

    static boolean matches(Response response){
        int code=response.code();
        if(code==410)return true; // The image origin explicitly reports that this resource is gone.
        if(code!=401&&code!=403&&code!=404||response.body()==null)return false;
        // A plain 401/403 may be an invalid Key, and an ordinary 404 may be a bad path.
        // Read only a bounded error prefix; never log it or save it in the receipt.
        String body;
        try{body=response.peekBody(MAX_ERROR_BYTES).string().trim();}catch(IOException unavailable){return false;}
        if(body.startsWith("{"))try{
            JSONObject root=new JSONObject(body),error=root.optJSONObject("error");
            return jsonExpiry(root)||(error!=null&&jsonExpiry(error));
        }catch(JSONException malformed){return false;}
        if(body.startsWith("<Error>")||body.startsWith("<?xml")&&body.contains("<Error>")){
            Matcher field=XML_CODE.matcher(body);
            if(field.find()&&(expiredCode(field.group(1))||"ExpiredToken".equals(field.group(1))))return true;
            field=XML_MESSAGE.matcher(body);
            return field.find()&&(expiredMessage(field.group(1))||"The provided token has expired.".equals(field.group(1).trim()));
        }
        return expiredMessage(body);
    }
    private static boolean jsonExpiry(JSONObject value){
        return expiredCode(value.optString("code"))||expiredMessage(value.optString("message"));
    }
    private static boolean expiredCode(String value){
        switch(value.trim().toLowerCase(Locale.ROOT).replace("_","")){
        case "requestexpired":case "signatureexpired":case "expiredsignature":
        case "expiredurl":case "urlexpired":case "signedurlexpired":case "linkexpired":return true;
        default:return false;
        }
    }
    private static boolean expiredMessage(String value){
        String text=value.trim().toLowerCase(Locale.ROOT);
        if(text.endsWith("."))text=text.substring(0,text.length()-1);
        switch(text){
        case "request has expired":case "signature has expired":
        case "url has expired":case "signed url has expired":case "link has expired":
        case "the provided token has expired":return true;
        default:return false;
        }
    }
    static String fingerprint(String url){
        // Compare the actual wire URL (including its query). Persist a digest, not a second signed URL.
        String wire=HttpUrl.get(Gateway.secure(url,true).toASCIIString()).toString();
        try{
            byte[] digest=MessageDigest.getInstance("SHA-256").digest(wire.getBytes(StandardCharsets.UTF_8));
            char[] hex="0123456789abcdef".toCharArray(),out=new char[digest.length*2];
            for(int i=0;i<digest.length;i++){out[2*i]=hex[(digest[i]>>4)&15];out[2*i+1]=hex[digest[i]&15];}
            return new String(out);
        }catch(NoSuchAlgorithmException impossible){throw new AssertionError(impossible);}
    }
    private ImageLinkExpiry(){}
}
