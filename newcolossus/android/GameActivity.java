package io.idlegreg.newcolossus;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.*;
import android.util.AtomicFile;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;
import static java.nio.charset.StandardCharsets.UTF_8;

public final class GameActivity extends Activity {
    static final String BASE="file:///android_asset/web/";
    static final int EXPORT=21, IMPORT=22;
    final ExecutorService io=Executors.newFixedThreadPool(2);
    WebView view;
    AtomicFile snapshot;
    File pending;
    ValueCallback<Uri[]> picker;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        snapshot=new AtomicFile(new File(getFilesDir(),"UserData/IdleGregIndependent/snapshot.json"));
        pending=new File(getCacheDir(),"pending-export.json");
        // Local development diagnostics only on Android SDK emulators.
        WebView.setWebContentsDebuggingEnabled(Build.HARDWARE.startsWith("ranchu") || Build.HARDWARE.startsWith("goldfish"));
        view=new WebView(this);
        WebSettings s=view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(true);
        s.setSupportZoom(false);
        // The only entry point is the packaged launch page. No arbitrary file access.
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setBlockNetworkLoads(false);
        view.setBackgroundColor(0xff101713);
        view.setWebViewClient(new Local());
        view.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(picker!=null)return false;
                picker=callback;
                try {startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),IMPORT);}
                catch(Exception ex){picker=null;callback.onReceiveValue(null);toast("无法打开文件选择器");}
                return true;
            }
        });
        view.addJavascriptInterface(new Bridge(),"GregAndroid");
        android.widget.FrameLayout frame=new android.widget.FrameLayout(this);
        frame.addView(view,new android.widget.FrameLayout.LayoutParams(-1,-1));
        setContentView(frame);
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((v,i)->{
                android.graphics.Insets pad=i.getInsets(WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                v.setPadding(pad.left,pad.top,pad.right,pad.bottom);
                return WindowInsets.CONSUMED;
            });
        } else if(Build.VERSION.SDK_INT>=28){
            WindowManager.LayoutParams a=getWindow().getAttributes();
            a.layoutInDisplayCutoutMode=WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_NEVER;
            getWindow().setAttributes(a);
        }
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0,this::goBack);
        view.loadUrl(BASE+"launch.html");
    }
    @Override public void onWindowFocusChanged(boolean focus){
        super.onWindowFocusChanged(focus);
        if(!focus)return;
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController c=getWindow().getInsetsController();
            if(c!=null){
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                c.hide(WindowInsets.Type.systemBars());
            }
        }else view.setSystemUiVisibility(5894);
    }
    void goBack(){
        view.evaluateJavascript("window.ncBack?.()??false",v->{if("false".equals(v))moveTaskToBack(true);});
    }
    @Override public void onBackPressed(){goBack();}
    @Override protected void onPause(){
        view.evaluateJavascript("if(typeof Game!=='undefined')Game.save();void 0",null);
        view.onPause();super.onPause();
    }
    @Override protected void onResume(){super.onResume();view.onResume();}
    @Override protected void onDestroy(){
        io.shutdownNow();
        view.removeJavascriptInterface("GregAndroid");view.destroy();super.onDestroy();
    }
    void toast(String text){runOnUiThread(()->Toast.makeText(this,text,Toast.LENGTH_SHORT).show());}
    static WebResourceResponse blocked(){
        return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    final class Local extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){
            return !r.isForMainFrame()||!(BASE+"launch.html").equals(r.getUrl().toString());
        }
        @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
            Uri u=r.getUrl();
            if(r.isForMainFrame())return (BASE+"launch.html").equals(u.toString())?null:blocked();
            if("https".equals(u.getScheme()) ||
               ("http".equals(u.getScheme()) && "127.0.0.1".equals(u.getHost())))return null;
            return u.toString().startsWith("file:///android_asset/")?null:blocked();
        }
    }
    static String readText(InputStream in,int limit)throws IOException{
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        byte[] b=new byte[16384];int n;
        while((n=in.read(b))!=-1){
            if(out.size()+n>limit)throw new IOException("数据过大");
            out.write(b,0,n);
        }
        return out.toString("UTF-8");
    }
    final class Bridge {
        @JavascriptInterface public synchronized boolean write(String raw){
            if(raw==null||raw.length()>8000000)return false;
            FileOutputStream out=null;
            try{
                new JSONObject(raw);
                out=snapshot.startWrite();
                out.write(raw.getBytes(UTF_8));
                snapshot.finishWrite(out);return true;
            }catch(Exception e){if(out!=null)snapshot.failWrite(out);return false;}
        }
        @JavascriptInterface public synchronized String read(){
            try{return new String(snapshot.readFully(),UTF_8);}
            catch(FileNotFoundException e){return snapshot.getBaseFile().exists()?"error":null;}
            catch(Exception e){return "error";}
        }
        @JavascriptInterface public synchronized void exportFile(String raw){
            if(raw==null||raw.length()>8000000){toast("导出数据过大");return;}
            try(FileOutputStream out=new FileOutputStream(pending)){
                out.write(raw.getBytes(UTF_8));
            }catch(IOException e){toast("暂存失败");return;}
            runOnUiThread(()->{
                try{startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/json").putExtra(Intent.EXTRA_TITLE,"IdleGreg-"+System.currentTimeMillis()+".json"),EXPORT);}
                catch(Exception ex){pending.delete();toast("无法创建文档");}
            });
        }
        @JavascriptInterface public boolean send(int id,String method,String url,String auth,String data){
            boolean post="POST".equals(method)&&"https://api.deepseek.com/chat/completions".equals(url);
            if(!post&&!("GET".equals(method)&&"https://api.deepseek.com/user/balance".equals(url)))return false;
            if(id<=0||auth==null||!auth.matches("Bearer [!-~]{1,1017}")||data==null||data.length()>8000000)return false;
            io.execute(()->request(id,url,auth,post?data:null));return true;
        }
    }
    void request(int id,String url,String auth,String data){
        HttpsURLConnection c=null;
        try{
            c=(HttpsURLConnection)new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);c.setUseCaches(false);
            c.setConnectTimeout(15000);c.setReadTimeout(data==null?15000:180000);
            c.setRequestProperty("Authorization",auth);
            if(data!=null){
                c.setRequestMethod("POST");c.setDoOutput(true);
                c.setRequestProperty("Content-Type","application/json");
                try(OutputStream out=c.getOutputStream()){out.write(data.getBytes(UTF_8));}
            }
            int status=c.getResponseCode();
            try(InputStream in=status>=400?c.getErrorStream():c.getInputStream()){
                result(id,status,in==null?"":readText(in,8000000));
            }
        }catch(SocketTimeoutException e){result(id,0,"timeout");}
        catch(Exception e){result(id,0,"DeepSeek 网络连接失败");}
        finally{if(c!=null)c.disconnect();}
    }
    void result(int id,int status,String text){
        runOnUiThread(()->{if(!isDestroyed())view.evaluateJavascript("window.ncResult?.("+id+","+status+","+JSONObject.quote(text)+")",null);});
    }
    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        Uri uri=result==RESULT_OK&&data!=null?data.getData():null;
        if(uri!=null&&!"content".equals(uri.getScheme()))uri=null;
        if(code==IMPORT&&picker!=null){picker.onReceiveValue(uri==null?null:new Uri[]{uri});picker=null;}
        if(code==EXPORT){
            if(uri==null){pending.delete();return;}
            final Uri dest=uri;
            io.execute(()->{
                try{
                    try(InputStream in=new FileInputStream(pending);OutputStream out=getContentResolver().openOutputStream(dest,"wt")){
                        byte[] b=new byte[16384];int n;while((n=in.read(b))!=-1)out.write(b,0,n);
                    }
                    toast("存档已导出");
                }catch(Exception e){toast("导出失败，请重试");}
                finally{pending.delete();}
            });
        }
    }
}
