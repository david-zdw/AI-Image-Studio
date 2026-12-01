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
        String address=reply.statusUrl!=null?reply.statusUrl:location;
        URI status=null;
        if(address!=null&&!address.trim().isEmpty())try{
            URI candidate=Gateway.secure(request.resolve(address.trim()).toString(),true);
            if(receipt.getString("origin").equals(Gateway.origin(candidate)))status=candidate;
        }catch(IllegalArgumentException invalid){/* Preserve the receipt, not an unsafe URL. */}
        if(status!=null)receipt.put("statusUrl",status.toASCIIString());
        else receipt.put("error",NO_STATUS);
    }
    private RemoteReply(){}
}
