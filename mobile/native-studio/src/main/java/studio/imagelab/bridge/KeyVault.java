package studio.imagelab.bridge;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** Only ciphertext enters app preferences; plaintext keys never go back to JS. */
final class KeyVault implements StudioHttp.Credentials {
    private static final String ALIAS="studio.gateway.aes.v1", SETTINGS="settings", HTTP_SCOPE="connection.http.scope";
    private final SharedPreferences prefs,legacy;
    KeyVault(Context ctx) {
        prefs=ctx.getSharedPreferences("studio_journal_v1",Context.MODE_PRIVATE);
        legacy=ctx.getSharedPreferences("gateway_vault_v1",Context.MODE_PRIVATE);
    }
    // Calls are serialized by the same prefs lock even across module instances.
    private SecretKey secret(boolean create) throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        if(ks.containsAlias(ALIAS))return (SecretKey)ks.getKey(ALIAS,null);
        if(!create)throw new IllegalStateException("请重新保存通道密钥");
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }
    private static String slot(String scope){return "connection.key."+scope;}
    private String sealed(String scope){return prefs.contains(slot(scope))?prefs.getString(slot(scope),""):legacy.getString(scope,"");}
    private static String format(String value){
        String v=value==null?"":value.trim();
        if(v.length()>8192||v.chars().anyMatch(c->c<33||c>126))throw new IllegalArgumentException("密钥包含无效字符");
        return v;
    }
    private String seal(String scope,String v)throws Exception{
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,secret(true));cipher.updateAAD(scope.getBytes(StandardCharsets.UTF_8));
        byte[] plain=v.getBytes(StandardCharsets.UTF_8);
        try{return Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+"."+Base64.encodeToString(cipher.doFinal(plain),Base64.NO_WRAP);}finally{Arrays.fill(plain,(byte)0);}
    }
    private void commit(SharedPreferences.Editor edit,String... slots)throws IOException {
        String[] before=new String[slots.length];
        for(int i=0;i<slots.length;i++)before[i]=prefs.getString(slots[i],null);
        if(edit.commit())return;
        // SharedPreferences updates its in-memory map even when writing fails. Restore
        // it before releasing the same lock used to authorize and read credentials.
        SharedPreferences.Editor undo=prefs.edit();
        for(int i=0;i<slots.length;i++){if(before[i]==null)undo.remove(slots[i]);else undo.putString(slots[i],before[i]);}
        undo.commit();
        throw new IOException("设置未保存；旧连接保持不变，请检查存储后重试");
    }
    private static JSONObject config(String raw)throws Exception{
        if(raw==null||raw.length()>280000)throw new IllegalArgumentException("设置过大");
        return new JSONObject(raw);
    }
    private static String profileBase(JSONObject settings,String provider)throws Exception {
        return settings.getJSONObject("providers").getJSONObject(provider).getString("baseUrl");
    }
    private static String approval(String provider){return HTTP_SCOPE+"."+provider;}
    private boolean allowed(String scope){return Gateway.confirmed(scope,prefs.getString(approval(scope.substring(0,scope.indexOf('|'))),null));}
    void saveSettings(String raw)throws Exception{
        JSONObject settings=config(raw);
        synchronized(prefs){
            java.util.List<String> slots=new java.util.ArrayList<>();slots.add(SETTINGS);
            SharedPreferences.Editor edit=prefs.edit().putString(SETTINGS,settings.toString());
            for(String provider:Gateway.providers()) {
                String approvalSlot=approval(provider),approved=prefs.getString(approvalSlot,null);
                if(approved==null)continue;
                boolean preserve=false;
                try{preserve=Gateway.confirmed(Gateway.scope(provider,profileBase(settings,provider)),approved);}catch(Exception ignored){}
                if(!preserve){edit.remove(approvalSlot);slots.add(approvalSlot);}
            }
            commit(edit,slots.toArray(new String[0]));
        }
    }
    void saveConnection(String provider,String raw,String value,String confirmedOrigin)throws Exception{
        JSONObject settings=config(raw);
        JSONObject profile=settings.getJSONObject("providers").getJSONObject(Gateway.provider(provider));
        URI base=Gateway.endpoint(provider,profile.getString("baseUrl"));
        String origin=Gateway.origin(base), scope=Gateway.apiScope(provider,base,origin), path=profile.getString("endpointPath");
        if(path.length()>200||!path.startsWith("/")||path.startsWith("//"))throw new IllegalArgumentException("接口路径无效");
        Gateway.endpoint(provider,origin+path);
        boolean http=Gateway.cleartext(base);
        String v=format(value);
        synchronized(prefs){
            boolean matches=origin.equals(confirmedOrigin);
            if(http&&!matches&&!allowed(scope))throw new IllegalArgumentException("请明确确认此地址的明文 HTTP 风险");
            if(confirmedOrigin!=null&&!confirmedOrigin.isEmpty()&&(!http||!matches))throw new IllegalArgumentException("明文确认与地址不一致");
            String keySlot=slot(scope),approvalSlot=approval(provider);
            SharedPreferences.Editor edit=prefs.edit().putString(SETTINGS,settings.toString());
            if(http)edit.putString(approvalSlot,scope);else edit.remove(approvalSlot);
            if(!v.isEmpty())edit.putString(keySlot,seal(scope,v));
            commit(edit,SETTINGS,approvalSlot,keySlot);
        }
    }
    void put(String scope,String value)throws Exception{
        String v=format(value);
        if(scope.contains("|http://")&&!v.isEmpty())throw new IllegalArgumentException("HTTP 密钥须通过连接设置保存");
        synchronized(prefs){
            String keySlot=slot(scope);
            // Empty overrides legacy ciphertext, so deleting never revives a prior key.
            commit(prefs.edit().putString(keySlot,v.isEmpty()?"":seal(scope,v)),keySlot);
        }
    }
    boolean has(String scope){synchronized(prefs){return (!scope.contains("|http://")||allowed(scope))&&!sealed(scope).isEmpty();}}
    @Override public String getForEndpoint(String scope,boolean cleartext)throws Exception{
        synchronized(prefs){if(cleartext&&!allowed(scope))throw new IllegalArgumentException("请先保存并确认此地址的明文 HTTP 设置");return get(scope);}
    }
    @Override public String get(String scope)throws Exception{
        synchronized(prefs){
            String s=sealed(scope);if(s.isEmpty())throw new IllegalStateException("请先为此通道和地址配置密钥");
            String[] a=s.split("\\.",2);if(a.length!=2)throw new IllegalStateException("请重新保存密钥");
            Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,secret(false),new GCMParameterSpec(128,Base64.decode(a[0],Base64.NO_WRAP)));c.updateAAD(scope.getBytes(StandardCharsets.UTF_8));
            byte[] plain=c.doFinal(Base64.decode(a[1],Base64.NO_WRAP));try{return new String(plain,StandardCharsets.UTF_8);}finally{Arrays.fill(plain,(byte)0);}
        }
    }
}
