import { ToastProvider } from "@/components/ui/toast";
export default function SupportLayout({
  children,
}: { children: React.ReactNode }) {
  return <ToastProvider>{children}</ToastProvider>;
}
