package studio.imagelab.bridge;

import java.net.URI;
import java.util.Locale;
import java.util.Set;
import java.util.HashSet;
import java.util.Arrays;

/** Plain-Java boundary shared by KeyStore and the HTTP adapter. No cookies, no logging. */
final class Gateway {
    private static final Set<String> IDS = new HashSet<>(Arrays.asList("agnes", "openai", "grok", "minimax", "seedream", "nanobanana", "openai-compatible"));
    private Gateway() {}
    static Set<String> providers(){return java.util.Collections.unmodifiableSet(IDS);}
    static String provider(String id) { if (!IDS.contains(id)) throw new IllegalArgumentException("未知通道"); return id; }
    static URI secure(String raw, boolean signed) { return parse(raw,signed,false); }
    private static final Set<String> PRESET_HOSTS=new HashSet<>(Arrays.asList("apihub.agnes-ai.cn","api.openai.com","api.x.ai","api.minimax.io","ark.cn-beijing.volces.com","generativelanguage.googleapis.com"));
    static URI endpoint(String provider,String raw) {
        provider(provider);
        URI target=parse(raw,false,true);
        String host=target.getHost().toLowerCase(Locale.ROOT).replaceFirst("\\.$","");
        if("api.example.com".equals(host)||(cleartext(target)&&PRESET_HOSTS.contains(host)))throw new IllegalArgumentException("请填写自己的服务地址；官方服务必须使用 HTTPS");
        return target;
    }
    private static URI parse(String raw,boolean signed,boolean allowHttp) {
        if(raw==null||raw.length()>16384||raw.indexOf('\\')>=0) throw new IllegalArgumentException("地址无效");
        URI uri;
        try{uri=URI.create(raw);}catch(RuntimeException ex){throw new IllegalArgumentException("地址无效");}
        boolean https="https".equalsIgnoreCase(uri.getScheme());
        if((!https&&(!allowHttp||!"http".equalsIgnoreCase(uri.getScheme())))||uri.getHost()==null||uri.getRawUserInfo()!=null||uri.getRawFragment()!=null||(!signed&&uri.getRawQuery()!=null)||uri.getPort()==0||uri.getPort()>65535||uri.getRawAuthority().endsWith(":"))throw new IllegalArgumentException("需要有效的服务地址；图片和官方服务只支持 HTTPS");
        return uri;
    }
    static boolean cleartext(URI uri) { return "http".equalsIgnoreCase(uri.getScheme()); }
    static String origin(URI uri) {
        boolean http=cleartext(uri);String host=uri.getHost().toLowerCase(Locale.ROOT);int port=uri.getPort();
        return (http?"http://":"https://")+host+(port<0||port==(http?80:443)?"":":"+port);
    }
    static String scope(String id,String base) { return provider(id)+"|"+origin(endpoint(id,base)); }
    static String apiScope(String id,URI target,String credentialOrigin){
        if(!origin(target).equals(credentialOrigin))throw new IllegalArgumentException("接口与绑定地址不一致");
        return provider(id)+"|"+credentialOrigin;
    }
    static boolean confirmed(String scope,String confirmedScope) { return scope.equals(confirmedScope); }
    static boolean authenticateImage(URI target,String credentialOrigin,int hop){return hop==0&&origin(target).equals(credentialOrigin);}
}
