import { AuthView } from "@neondatabase/auth-ui";

export const dynamic = "force-dynamic";

export default async function AuthPage({
  params,
}: {
  params: Promise<{ path: string }>;
}) {
  const { path } = await params;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-5 text-center">
          <p className="text-xl font-extrabold tracking-tight text-slate-900">
            gridtwin<span className="text-blue-600">.</span>
          </p>
          <p className="mt-1 text-sm text-slate-500">Secure energy intelligence workspace</p>
        </div>
        <AuthView path={path} />
      </div>
    </main>
  );
}
