import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata={title:"Flow Health & Fitness — Wellness that adapts to you",description:"Personalized movement and meal planning for your body, environment, ability and goals.",icons:{icon:"/favicon.svg",shortcut:"/favicon.svg"}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
