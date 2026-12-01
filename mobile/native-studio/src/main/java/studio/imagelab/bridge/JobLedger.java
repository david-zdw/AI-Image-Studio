package studio.imagelab.bridge;

import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Durable process job states. No network call, RN object or credential belongs here. */
final class JobLedger {
    static final String KEY="jobs_v2";
    static final String QUEUED="queued", GENERATING="generating", REMOTE="remote", DOWNLOADING="downloading",
            LOCAL="local", UNKNOWN="unknown", FAILED="failed";
    private static final Pattern ID=Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
    static boolean validId(String id){return id!=null&&ID.matcher(id).matches();}
    static JSONObject find(JSONArray rows,String id){
        if(validId(id))for(int i=0;i<rows.length();i++){
            JSONObject item=rows.optJSONObject(i);if(item!=null&&id.equals(item.optString("id")))return item;
        }
        return null;
    }
    static int queued(JSONArray rows){
        int n=0;for(int i=0;i<rows.length();i++)if(QUEUED.equals(rows.optJSONObject(i).optString("phase")))n++;
        return n;
    }
    static JSONArray replace(JSONArray rows,String id,JSONObject value)throws JSONException{
        if(!validId(id)||value!=null&&!id.equals(value.optString("id")))throw new IllegalArgumentException("无效的任务编号");
        JSONArray next=new JSONArray();boolean inserted=false;
        for(int i=0;i<rows.length();i++){
            JSONObject old=rows.getJSONObject(i);
            if(id.equals(old.optString("id"))){if(!inserted&&value!=null)next.put(value);inserted=true;}
            else next.put(old);
        }
        if(!inserted&&value!=null)next.put(value);
        return next;
    }
    static boolean retrievable(JSONObject row){
        String phase=row.optString("phase");
        return LOCAL.equals(phase)||((DOWNLOADING.equals(phase)||"download".equals(phase))&&hasImageUrl(row))||(REMOTE.equals(phase)&&hasStatusUrl(row));
    }
    static boolean autoBlocked(JSONObject row){
        return !LOCAL.equals(row.optString("phase"))&&row.optBoolean("autoBlocked");
    }
    private static boolean hasImageUrl(JSONObject row){
        try{Gateway.secure(row.optString("url"),true);return true;}catch(IllegalArgumentException invalid){return false;}
    }
    static boolean hasStatusUrl(JSONObject row){
        if(!RemoteReply.validId(row.optString("remoteId")))return false;
        try{return row.optString("origin").equals(Gateway.origin(Gateway.secure(row.optString("statusUrl"),true)));}
        catch(IllegalArgumentException invalid){return false;}
    }
    static JSONObject recover(JSONObject row,boolean hasLocal)throws JSONException{
        String phase=row.optString("phase");
        if(hasLocal)return row.put("phase",LOCAL);
        if(QUEUED.equals(phase))return row.put("phase",FAILED).put("error","应用进程已停止，这笔排队任务未发送；如需生成请重新确认。");
        if(GENERATING.equals(phase)||LOCAL.equals(phase)||UNKNOWN.equals(phase)||REMOTE.equals(phase)
                ||DOWNLOADING.equals(phase)||"download".equals(phase)){
            if(hasImageUrl(row))return row.put("phase",DOWNLOADING);
            if(hasStatusUrl(row))return row.put("phase",REMOTE);
            if(RemoteReply.validId(row.optString("remoteId"))){
                row.put("phase",REMOTE);
                if(!row.has("error"))row.put("error",RemoteReply.NO_STATUS);
                return row;
            }
            if(UNKNOWN.equals(phase)&&row.has("error"))return row;
            return row.put("phase",UNKNOWN).put("error","应用进程已停止，无法确认服务商是否接单或计费；不会自动重发。");
        }
        return row;
    }
    private JobLedger(){}
}
