import type { Metadata } from "next";
import { AuthForm } from "@/components/AuthForm";

export const metadata: Metadata = { title: "Бүртгүүлэх · Хөдөлгөөн таних систем" };

export default function RegisterPage() {
  return <AuthForm mode="register" />;
}
