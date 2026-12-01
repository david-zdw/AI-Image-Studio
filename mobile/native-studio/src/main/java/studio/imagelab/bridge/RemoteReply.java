package studio.imagelab.bridge;

import java.net.URI;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

/** Only an explicit job ID plus a caller-bound HTTPS status endpoint is resumable. */
final class RemoteReply {
    static final String NO_STATUS="服务商返回了任务编号，但未提供可安全查询的状态地址；可向服务商核对，不会自动重发。";
    private static final Pattern ID=Pattern.compile("[A-Za-z0-9][A-Za-z0-9._:-]{0,119}");
    static boolean validId(String id){return id!=null&&ID.matcher(id).matches();}
    static void checkpoint(JSONObject receipt,ImageReply reply,String location,URI request)throws JSONException{
        receipt.put("phase",JobLedger.REMOTE).put("remoteId",reply.jobId);
        URI status=status(reply,location,request,receipt.getString("origin"));
        if(status!=null){receipt.put("statusUrl",status.toASCIIString());JobFailure.clear(receipt);}
        else JobFailure.noResponse(NO_STATUS).put(receipt,NO_STATUS);
    }
    static URI status(ImageReply reply,String location,URI request,String origin){
        URI endpoint=trusted(reply.statusUrl,request,origin);
        return endpoint==null?trusted(location,request,origin):endpoint;
    }
    private static URI trusted(String address,URI request,String origin){
        if(address!=null&&!address.trim().isEmpty()&&address.length()<=16384)try{
            URI candidate=Gateway.secure(request.resolve(address.trim()).toString(),true);
            if(origin.equals(Gateway.origin(candidate)))return candidate;
        }catch(IllegalArgumentException invalid){/* Preserve the receipt, not an unsafe URL. */}
        return null;
    }
    private RemoteReply(){}
}
