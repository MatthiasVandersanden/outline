import DialogsStore, { modalCloseDelay } from "./DialogsStore";

describe("DialogsStore", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const open = (store: DialogsStore, id: string) => {
    store.openModal({ id, title: id, content: null });
    vi.advanceTimersByTime(0);
  };

  it("keeps a closed modal in the stack while it animates out", () => {
    const store = new DialogsStore();
    open(store, "a");
    expect(store.openModalCount).toBe(1);

    store.closeModal("a");
    expect(store.modalStack.get("a")?.isOpen).toBe(false);
    expect(store.openModalCount).toBe(0);

    vi.advanceTimersByTime(modalCloseDelay);
    expect(store.modalStack.has("a")).toBe(false);
  });

  it("ignores closing a modal twice or one that is not open", () => {
    const store = new DialogsStore();
    open(store, "a");

    store.closeModal("a");
    const closed = store.modalStack.get("a");
    store.closeModal("a");
    store.closeModal("unknown");

    expect(store.modalStack.get("a")).toBe(closed);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("keeps a modal that is opened again with the same id", () => {
    const store = new DialogsStore();
    open(store, "a");
    store.closeModal("a");
    open(store, "a");

    vi.advanceTimersByTime(modalCloseDelay);
    expect(store.modalStack.get("a")?.isOpen).toBe(true);
  });

  it("removes every modal at once when all are closed", () => {
    const store = new DialogsStore();
    open(store, "a");
    open(store, "b");
    store.closeModal("a");
    store.closeAllModals();

    expect(store.modalStack.size).toBe(0);
    vi.advanceTimersByTime(modalCloseDelay);
    expect(store.modalStack.size).toBe(0);
  });
});
