import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata={title:"Flow Health & Fitness — Wellness that adapts to you",description:"Personalized movement and meal planning for your body, environment, ability and goals.",manifest:"/manifest.webmanifest",applicationName:"Flow Health & Fitness",appleWebApp:{capable:true,statusBarStyle:"default",title:"FlowHF"},formatDetection:{telephone:false},icons:{icon:[{url:"/flowhf-app-icon-192-v4.png",sizes:"192x192",type:"image/png"},{url:"/flowhf-app-icon-512-v4.png",sizes:"512x512",type:"image/png"}],shortcut:"/flowhf-app-icon-192-v4.png",apple:{url:"/flowhf-app-icon-192-v4.png",sizes:"192x192",type:"image/png"}}};
export const viewport: Viewport={width:"device-width",initialScale:1,maximumScale:5,viewportFit:"cover",themeColor:"#f8fcfa"};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
