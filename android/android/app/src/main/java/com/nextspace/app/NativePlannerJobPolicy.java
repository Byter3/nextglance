package com.nextspace.app;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.net.URI;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Scheduler-only settings: this job can publish planner metadata and nothing else. */
final class NativePlannerJobPolicy {
    static final int MAX_INPUT=64*1024*1024, MAX_EFFECTS=512;
    private static final String ROOT="Workspace/Nextspace";
    private static final String GENERATION="data-[a-f0-9-]{36}";
    private static final String FAMILY="links|plans|properties|workflow|arrangements";
    private static final String DIRECTORY="Workspace(?:/Nextspace(?:/"+GENERATION+"(?:/(?:"+FAMILY+"))?)?)?";
    private static final String FILE=ROOT+"/(?:manifest\\.json|"+GENERATION+"/(?:(?:core|organization|settings|dependencies|identities|legacy-import|legacy-original)\\.json|(?:"+FAMILY+")/[a-f0-9]{64}\\.json))";
    private static final String PLANNER_PROPERTIES="<?xml version=\"1.0\"?><d:propfind xmlns:d=\"DAV:\" xmlns:c=\"urn:ietf:params:xml:ns:caldav\" xmlns:a=\"http://apple.com/ns/ical/\" xmlns:cs=\"http://calendarserver.org/ns/\"><d:prop><d:getetag/><d:resourcetype/></d:prop></d:propfind>";
    private static final Set<String> TRANSIENT=Set.of("TIMEOUT","NETWORK","NEXTCLOUD","PLANNER_READ_CHANGED","PLANNER_WRITE_CHANGED");
    record Request(String url,String method,Map<String,List<String>> headers,String body,int limit){}

    static Request request(String base,String username,JsonObject call,boolean receipt)throws Exception {
        String url=text(call,"url"),method=text(call,"method"),body=call.has("body")?text(call,"body"):null;
        int limit=integer(call,"maxBytes",NativeSyncPolicy.RESPONSE_BYTES);
        if(limit==0||!Set.of("GET","PROPFIND","PUT","MKCOL").contains(method))throw denied();
        URI target=NativeRequestPolicy.checkedTarget(base,url);
        String prefix=new URI(base).getPath().replaceAll("/+$", "");
        String relative=target.getPath().substring(prefix.length()+1).replaceAll("/+$", "");
        var inputHeaders=call.getAsJsonObject("headers");
        boolean discovery=Set.of("ocs/v2.php/cloud/user","ocs/v2.php/cloud/capabilities").contains(relative);
        if(discovery) {
            if(!"GET".equals(method)||!"format=json".equals(target.getRawQuery()))throw denied();
        } else {
            String files="remote.php/dav/files/"+username+"/";
            if(!relative.startsWith(files)||target.getRawQuery()!=null)throw denied();
            String path=relative.substring(files.length());
            boolean legacy="Workspace/planner.json".equals(path),file=path.matches(FILE),directory=path.matches(DIRECTORY);
            if("PROPFIND".equals(method)) {
                String depth=text(inputHeaders,"Depth");
                if(!PLANNER_PROPERTIES.equals(body)||
                        !("0".equals(depth)||"1".equals(depth)&&directory&&path.startsWith(ROOT+"/data-")))throw denied();
            }
            if(!switch(method) {
                case "GET" -> file||legacy;
                case "PROPFIND" -> file||legacy||directory;
                case "PUT" -> file&&receipt;
                case "MKCOL" -> directory&&receipt;
                default -> false;
            })throw denied();
        }
        Map<String,List<String>> headers=new LinkedHashMap<>();
        var names=new java.util.HashSet<String>();
        for(var entry:inputHeaders.entrySet()) {
            if(!entry.getValue().isJsonPrimitive()||!entry.getValue().getAsJsonPrimitive().isString()||
                    !names.add(entry.getKey().toLowerCase(java.util.Locale.ROOT)))throw denied();
            headers.put(entry.getKey(),List.of(entry.getValue().getAsString()));
        }
        NativeRequestPolicy.checkedRequest("direct",base,username,url,method,headers,body);
        return new Request(url,method,headers,body,limit);
    }

    static boolean receipt(String text,String key)throws Exception {
        JsonObject envelope=JsonParser.parseString(text).getAsJsonObject(),value=envelope.getAsJsonObject("value");
        if(integer(envelope,"version",1)!=1||integer(value,"version",1)!=1||!key.equals(text(value,"accountKey")))throw denied();
        JsonObject publication=value.has("publication")?value.getAsJsonObject("publication"):null;
        return publication!=null&&text(publication,"hash").matches("[a-f0-9]{64}");
    }

    static boolean retry(String code){return code!=null&&TRANSIENT.contains(code);}

    static String text(JsonObject value,String key)throws Exception {
        var item=value.get(key);
        if(item==null||!item.isJsonPrimitive()||!item.getAsJsonPrimitive().isString())throw denied();
        return item.getAsString();
    }

    static int integer(JsonObject value,String key,int maximum)throws Exception {
        var item=value.get(key);
        if(item==null||!item.isJsonPrimitive()||!item.getAsJsonPrimitive().isNumber())throw denied();
        double number=item.getAsDouble();
        if(!Double.isFinite(number)||number<0||number>maximum||number!=Math.rint(number))throw denied();
        return (int)number;
    }

    private static NativeLoginFlow.Failure denied(){return NativeSyncPolicy.failure("SECURITY","Invalid scheduled planner request.");}
}
