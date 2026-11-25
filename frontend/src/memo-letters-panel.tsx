import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import { api, type User } from "./lib/api";
import { Button } from "./components/ui/button";

type Letter = {
  id: string;
  title: string;
  body: string;
  authorId: string;
  status: "DRAFT" | "SUBMITTED" | "RETURNED" | "APPROVED";
};
type Action = { mode: "draft" | "review" | "submit"; letter?: Letter };

export function MemoLettersPanel({
  user,
  close,
}: {
  user: User;
  close: () => void;
}) {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<Action | null>(null);
  const cache = useQueryClient();
  const letters = useQuery({
    queryKey: ["memo-letters", user.id, page],
    queryFn: ({ signal }) =>
      api<Letter[]>(`/memo-letters?limit=20&page=${page}`, { signal }),
  });
  const save = useMutation({
    mutationFn: async (form: FormData) => {
      if (!action) return;
      const id = action.letter?.id;
      if (action.mode === "draft") {
        const body = {
          title: String(form.get("title") ?? "").trim(),
          body: String(form.get("body") ?? "").trim(),
        };
        await api(id ? "/memo-letters/" + id : "/memo-letters", {
          method: id ? "PATCH" : "POST",
          body,
        });
      } else if (action.mode === "submit") {
        await api("/memo-letters/" + id + "/submit", { method: "POST" });
      } else {
        const decision = String(form.get("decision") ?? "");
        const comment = String(form.get("comment") ?? "").trim();
        if (decision === "RETURNED" && !comment)
          throw new Error("Enter a comment before returning the letter.");
        await api("/memo-letters/" + id + "/reviews", {
          method: "POST",
          body: { decision, comment: comment || undefined },
        });
      }
    },
    onSuccess: () => {
      void cache.invalidateQueries({
        predicate: ({ queryKey }) =>
          ["memo-letters", "work-queue-options"].includes(String(queryKey[0])),
      });
      setAction(null);
    },
  });
  function select(next: Action | null) {
    save.reset();
    setAction(next);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(new FormData(event.currentTarget));
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="details activity-details">
          <Dialog.Close asChild>
            <Button
              className="close"
              aria-label="Close Memo letters"
              disabled={save.isPending}
            >
              <X size={18} />
            </Button>
          </Dialog.Close>
          <Dialog.Title>Memo letters</Dialog.Title>
          <Dialog.Description>
            An approved letter is required to add a Memo.
          </Dialog.Description>
          {action ? (
            <section>
              <h3>
                {action.mode === "draft"
                  ? action.letter
                    ? "Edit draft"
                    : "Draft letter"
                  : action.mode === "submit"
                    ? "Submit for review"
                    : "Review letter"}
              </h3>
              <form className="plant-form" onSubmit={submit}>
                {action.mode === "draft" ? (
                  <>
                    <label>
                      Title
                      <input
                        name="title"
                        required
                        maxLength={255}
                        defaultValue={action.letter?.title}
                      />
                    </label>
                    <label>
                      Letter
                      <textarea
                        name="body"
                        rows={8}
                        required
                        maxLength={20000}
                        defaultValue={action.letter?.body}
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <strong>{action.letter?.title}</strong>
                    <p className="memo-letter-body">{action.letter?.body}</p>
                    {action.mode === "review" && (
                      <>
                        <div className="plant-select-field">
                          <label htmlFor="memo-letter-decision">Decision</label>
                          <select id="memo-letter-decision" name="decision" required>
                            <option value="">Select a decision</option>
                            <option value="APPROVED">Approve</option>
                            <option value="RETURNED">
                              Return for revision
                            </option>
                          </select>
                        </div>
                        <label>
                          Review comment
                          <textarea name="comment" rows={3} maxLength={5000} />
                        </label>
                      </>
                    )}
                  </>
                )}
                {save.isError && (
                  <p className="error" role="alert">
                    {save.error.message ===
                    "Enter a comment before returning the letter."
                      ? save.error.message
                      : "Couldn’t save the letter action."}
                  </p>
                )}
                <div className="plant-form-actions">
                  <Button
                    disabled={save.isPending}
                    onClick={() => select(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    className="primary"
                    disabled={save.isPending}
                  >
                    {save.isPending
                      ? "Saving…"
                      : action.mode === "draft"
                        ? "Save draft"
                        : action.mode === "submit"
                          ? "Submit letter"
                          : "Save decision"}
                  </Button>
                </div>
              </form>
            </section>
          ) : (
            <section>
              {user.role === "ENGINEER" && (
                <Button
                  className="primary"
                  onClick={() => select({ mode: "draft" })}
                >
                  Draft letter
                </Button>
              )}
              {letters.isPending ? (
                <p>Loading letters…</p>
              ) : letters.isError ? (
                <p role="alert">
                  Couldn’t load letters.{" "}
                  <Button onClick={() => void letters.refetch()}>
                    Try again
                  </Button>
                </p>
              ) : letters.data.length ? (
                <ul>
                  {letters.data.map((letter) => {
                    const own = letter.authorId === user.id,
                      editable =
                        own &&
                        (letter.status === "DRAFT" ||
                          letter.status === "RETURNED");
                    return (
                      <li className="queue-component" key={letter.id}>
                        <div className="queue-panel-heading">
                          <strong>{letter.title}</strong>
                          <span className="plant-status">
                            {letter.status.replaceAll("_", " ")}
                          </span>
                        </div>
                        {editable && (
                          <div className="memo-letter-actions">
                            <Button
                              onClick={() => select({ mode: "draft", letter })}
                            >
                              Edit draft
                            </Button>
                            <Button
                              onClick={() => select({ mode: "submit", letter })}
                            >
                              Submit for review
                            </Button>
                          </div>
                        )}
                        {!own &&
                          user.role !== "ENGINEER" &&
                          letter.status === "SUBMITTED" && (
                            <div className="memo-letter-actions">
                              <Button
                                onClick={() =>
                                  select({ mode: "review", letter })
                                }
                              >
                                Review letter
                              </Button>
                            </div>
                          )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p>No letters in your review scope.</p>
              )}
              {(page > 1 || letters.data?.length === 20) && (
                <div className="work-pager">
                  <Button
                    disabled={page === 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    disabled={letters.data?.length !== 20}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
            </section>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
