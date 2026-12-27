import { runInAction } from "mobx";
import { observer } from "mobx-react";
import { useCallback } from "react";
import { toast } from "sonner";
import { errToString } from "@shared/utils/error";
import useStores from "~/hooks/useStores";
import history from "~/utils/history";
import type { FormData } from "./CollectionForm";
import { CollectionForm } from "./CollectionForm";

type Props = {
  onSubmit: () => void;
  /** The id of the collection to nest the new collection in, if any. */
  parentCollectionId?: string;
};

export const CollectionNew = observer(function CollectionNew_({
  onSubmit,
  parentCollectionId,
}: Props) {
  const { collections } = useStores();
  const handleSubmit = useCallback(
    async (data: FormData) => {
      try {
        const collection = await collections.save(
          parentCollectionId ? { ...data, parentCollectionId } : data
        );
        // Avoid flash of loading state for the new collection, we know it's empty.
        runInAction(() => {
          collection.documents = [];
        });
        onSubmit?.();
        history.push(collection.path);
      } catch (error) {
        toast.error(errToString(error));
      }
    },
    [collections, onSubmit, parentCollectionId]
  );

  return <CollectionForm handleSubmit={handleSubmit} />;
});
