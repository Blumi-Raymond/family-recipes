// 404 for any other address, in the page's language.
import { NotFoundView } from "@/components/not-found-view";

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-16 sm:px-6">
      <NotFoundView />
    </main>
  );
}
