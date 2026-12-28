package io.idlegreg.newcolossus;

import android.net.Uri;
import android.webkit.*;
import java.io.*;
import java.util.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import static io.idlegreg.newcolossus.GameActivity.*;

final class Local extends WebViewClient {
    static final String BASE="https://appassets.androidplatform.net/";
    static final String ENTRY=BASE+"index.html";
    static void configure(WebSettings s){
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setBlockNetworkLoads(true);
    }
    @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){
        return !r.isForMainFrame()||!(ENTRY).equals(r.getUrl().toString());
    }
    @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
        Uri u=r.getUrl();
        if(!"GET".equals(r.getMethod())||!u.toString().startsWith(BASE))return blocked();
        String path=u.getPath().substring(1);
        if(path.contains("..")||path.contains("\\")||path.startsWith("/")||path.indexOf(0)>=0)return blocked();
        boolean html=path.equals("index.html");
        if(html!=r.isForMainFrame())return blocked();
        String ext=path.substring(path.lastIndexOf('.')+1);
        String type=MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        if(ext.equals("js"))type="application/javascript";
        if(ext.equals("css"))type="text/css";
        if(type==null)type="application/octet-stream";
        try{
            InputStream in=w.getContext().getAssets().open(path.startsWith("_nc/")?path:"web/"+path);
            if(html){
                try(InputStream src=in){
                    String body=readText(src,2000000);
                    String inject="<script src=\"_nc/mobile.js\"></script><script src=\"_nc/inject.js\"></script>";
                    in=new ByteArrayInputStream(body.replace("</body>",inject+"</body>").getBytes(UTF_8));
                }
            }
            Map<String,String> h=new HashMap<>();
            h.put("Cache-Control","no-store");
            if(html)h.put("Content-Security-Policy","default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' data: blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
            return new WebResourceResponse(type,"UTF-8",200,"OK",h,in);
        }catch(IOException ex){return blocked();}
    }
}
