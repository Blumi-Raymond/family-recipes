// A recipe, book or scan that doesn't exist (or isn't hers): the header stays.
import { NotFoundView } from "@/components/not-found-view";

export default function AppNotFound() {
  return (
    <div className="py-6">
      <NotFoundView />
    </div>
  );
}
