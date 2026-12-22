import { CONTENT_DIMENSIONS, type ContentDimensionRootKey } from './default-tree';

export type DimensionTagGroup<T extends { rootKey: string | null }> = {
  key: ContentDimensionRootKey;
  name: string;
  tags: T[];
};

export function groupContentDimensionTags<T extends { rootKey: string | null }>(
  tags: T[],
): DimensionTagGroup<T>[] {
  return CONTENT_DIMENSIONS.map((dimension) => ({
    key: dimension.key,
    name: dimension.name,
    tags: tags.filter((tag) => tag.rootKey === dimension.key),
  }));
}
