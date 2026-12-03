import type { Metadata } from "next";
import { VoiceHelpPage } from "@/components/voice/voice-help";
import { VOICE_HELP } from "@/lib/voice/catalog";

export const metadata: Metadata = {
  title: "কী কী বলা যায়",
  description: "তাযকিরাহ অ্যাপে মুখে বলে কী কী করা যায়: নামাজের সময়, কুরআন ও তিলাওয়াত, দোয়া, খোঁজা, রিমাইন্ডার। ভয়েসে চালানো শুধু Android অ্যাপে।",
};

/**
 * কী কী বলা যায়: voice control's examples, the same page in both builds (page.mobile.tsx). The examples are handed
 * down from here, so the pages carry them without the rules that match what is heard; the app adds its mic.
 */
export default function VoiceHelp() {
  return <VoiceHelpPage help={VOICE_HELP} />;
}
