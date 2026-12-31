'use client';

import { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { clientFetch } from '@/components/client-fetch';
import { toast } from '@/components/toast';
import type { DictionaryDto } from '@/modules/dictionaries/service';

type DictionaryEditor = {
  id: string | null;
  name: string;
  description: string;
  builtin: boolean;
} | null;

type ItemEditor = {
  dictionaryId: string;
  dictionaryName: string;
  itemId: string | null;
  name: string;
  description: string;
} | null;

export function DictionariesClient({
  initialDictionaries,
}: {
  initialDictionaries: DictionaryDto[];
}) {
  const [dictionaries, setDictionaries] = useState(initialDictionaries);
  const [dictionaryEditor, setDictionaryEditor] = useState<DictionaryEditor>(null);
  const [itemEditor, setItemEditor] = useState<ItemEditor>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const itemCount = useMemo(
    () => dictionaries.reduce((sum, dictionary) => sum + dictionary.items.length, 0),
    [dictionaries],
  );

  async function refreshDictionaries() {
    const data = await clientFetch<{ dictionaries: DictionaryDto[] }>('/api/dictionaries');
    setDictionaries(data.dictionaries);
  }

  function openDictionaryEditor(dictionary?: DictionaryDto) {
    setError('');
    setDictionaryEditor({
      id: dictionary?.id ?? null,
      name: dictionary?.name ?? '',
      description: dictionary?.description ?? '',
      builtin: dictionary?.builtin ?? false,
    });
  }

  async function saveDictionary() {
    if (!dictionaryEditor || saving) return;
    const name = dictionaryEditor.name.trim();
    if (!name) {
      setError('请填写字典名称');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (dictionaryEditor.id) {
        await clientFetch(`/api/dictionaries/${dictionaryEditor.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...(dictionaryEditor.builtin ? {} : { name }),
            description: dictionaryEditor.description.trim(),
          }),
        });
        toast(`已保存字典「${name}」`);
      } else {
        await clientFetch('/api/dictionaries', {
          method: 'POST',
          body: JSON.stringify({
            name,
            description: dictionaryEditor.description.trim(),
          }),
        });
        toast(`已新增字典「${name}」`);
      }
      await refreshDictionaries();
      setDictionaryEditor(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function removeDictionary(dictionary: DictionaryDto) {
    if (dictionary.builtin) return;
    const ok = window.confirm(
      `删除字典「${dictionary.name}」？其下 ${dictionary.items.length} 个字典项也会一起删除，已使用这些分类的句子理解会变为未分类。`,
    );
    if (!ok) return;
    try {
      await clientFetch(`/api/dictionaries/${dictionary.id}`, { method: 'DELETE' });
      await refreshDictionaries();
      toast(`已删除字典「${dictionary.name}」`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'warn');
    }
  }

  function openItemEditor(
    dictionary: DictionaryDto,
    item?: DictionaryDto['items'][number],
  ) {
    setError('');
    setItemEditor({
      dictionaryId: dictionary.id,
      dictionaryName: dictionary.name,
      itemId: item?.id ?? null,
      name: item?.name ?? '',
      description: item?.description ?? '',
    });
  }

  async function saveItem() {
    if (!itemEditor || saving) return;
    const name = itemEditor.name.trim();
    if (!name) {
      setError('请填写字典项名称');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (itemEditor.itemId) {
        await clientFetch(
          `/api/dictionaries/${itemEditor.dictionaryId}/items/${itemEditor.itemId}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              name,
              description: itemEditor.description.trim(),
            }),
          },
        );
        toast(`已保存字典项「${name}」`);
      } else {
        await clientFetch(`/api/dictionaries/${itemEditor.dictionaryId}/items`, {
          method: 'POST',
          body: JSON.stringify({
            name,
            description: itemEditor.description.trim(),
          }),
        });
        toast(`已新增字典项「${name}」`);
      }
      await refreshDictionaries();
      setItemEditor(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function removeItem(dictionary: DictionaryDto, item: DictionaryDto['items'][number]) {
    const ok = window.confirm(
      `删除字典项「${item.name}」？` +
        (item.usage
          ? `当前已有 ${item.usage} 条句子理解使用该分类，删除后这些句子理解会变为未分类。`
          : '当前未被句子理解使用。') +
        '此操作不可恢复。',
    );
    if (!ok) return;
    try {
      await clientFetch(`/api/dictionaries/${dictionary.id}/items/${item.id}`, {
        method: 'DELETE',
      });
      await refreshDictionaries();
      toast(`已删除字典项「${item.name}」`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'warn');
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">字典管理 · Dictionaries</div>
          <h1>系统字典集中维护，句子理解分类从这里管理。</h1>
        </div>
        <button className="btn btn-primary" type="button" onClick={() => openDictionaryEditor()}>
          <Plus size={15} /> 新增字典
        </button>
      </div>

      <div className="stat-row mb-16" style={{ gridTemplateColumns: 'repeat(2, 1fr)', maxWidth: 520 }}>
        <div className="stat">
          <div className="label">字典总数</div>
          <div className="value">{dictionaries.length} <small>个</small></div>
        </div>
        <div className="stat">
          <div className="label">字典项总数</div>
          <div className="value">{itemCount} <small>项</small></div>
        </div>
      </div>

      <div className="col gap-12">
        {dictionaries.length === 0 ? (
          <div className="card card-pad lib-empty">暂无字典</div>
        ) : (
          dictionaries.map((dictionary) => (
            <article key={dictionary.id} className="card card-pad">
              <div
                className="row wrap gap-8"
                style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
              >
                <div>
                  <div className="row wrap gap-8" style={{ alignItems: 'center' }}>
                    <h2 style={{ fontSize: 15 }}>{dictionary.name}</h2>
                    <span className={`badge ${dictionary.builtin ? 'badge-ai' : 'badge-outline'}`}>
                      {dictionary.builtin ? '内置' : '自定义'}
                    </span>
                    {dictionary.key === 'understanding_category' ? (
                      <span className="badge badge-green">句子理解使用</span>
                    ) : null}
                  </div>
                  {dictionary.description ? (
                    <div className="small muted mt-8">{dictionary.description}</div>
                  ) : null}
                </div>
                <div className="row gap-6">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => openDictionaryEditor(dictionary)}
                  >
                    编辑
                  </button>
                  {!dictionary.builtin ? (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void removeDictionary(dictionary)}
                    >
                      删除
                    </button>
                  ) : null}
                </div>
              </div>

              <div
                className="row wrap gap-8"
                style={{ marginTop: 14, justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span className="small muted">字典项 {dictionary.items.length} 个</span>
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => openItemEditor(dictionary)}
                >
                  <Plus size={13} /> 新增字典项
                </button>
              </div>

              {dictionary.items.length ? (
                <div className="table-wrap" style={{ marginTop: 8 }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>名称</th>
                        <th>说明</th>
                        <th>使用</th>
                        <th style={{ width: 150 }}>操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dictionary.items.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <div className="cell-main">{item.name}</div>
                          </td>
                          <td>{item.description || '—'}</td>
                          <td>
                            <span className={`badge ${item.usage ? 'badge-green' : 'badge-outline'}`}>
                              {item.usage ? `已用 ${item.usage} 次` : '未使用'}
                            </span>
                          </td>
                          <td>
                            <div className="row gap-6">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => openItemEditor(dictionary, item)}
                              >
                                编辑
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={() => void removeItem(dictionary, item)}
                              >
                                删除
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="lib-empty" style={{ padding: '18px 0 6px' }}>
                  暂无字典项
                </div>
              )}
            </article>
          ))
        )}
      </div>

      {dictionaryEditor ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dictionary-editor-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) setDictionaryEditor(null);
          }}
        >
          <div className="modal">
            <div className="modal-head">
              <div>
                <h3 id="dictionary-editor-title">
                  {dictionaryEditor.id ? '编辑字典' : '新增字典'}
                </h3>
              </div>
              <button
                type="button"
                className="icon-btn"
                disabled={saving}
                onClick={() => setDictionaryEditor(null)}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label htmlFor="dictionary-name">字典名称</label>
                <input
                  id="dictionary-name"
                  className="input"
                  type="text"
                  maxLength={40}
                  value={dictionaryEditor.name}
                  disabled={dictionaryEditor.builtin}
                  onChange={(e) =>
                    setDictionaryEditor({ ...dictionaryEditor, name: e.target.value })
                  }
                  placeholder="例如：句子理解分类"
                />
                {dictionaryEditor.builtin ? (
                  <div className="hint">内置字典名称不可修改</div>
                ) : null}
              </div>
              <div className="field mt-12">
                <label htmlFor="dictionary-description">说明</label>
                <input
                  id="dictionary-description"
                  className="input"
                  type="text"
                  maxLength={300}
                  value={dictionaryEditor.description}
                  onChange={(e) =>
                    setDictionaryEditor({
                      ...dictionaryEditor,
                      description: e.target.value,
                    })
                  }
                  placeholder="这个字典用于什么场景…"
                />
              </div>
              {error ? (
                <div className="field-error" role="alert" style={{ marginTop: 10 }}>
                  {error}
                </div>
              ) : null}
              <div className="modal-foot" style={{ padding: '16px 0 0' }}>
                <span style={{ marginRight: 'auto' }} />
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={saving}
                  onClick={() => setDictionaryEditor(null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={saving}
                  onClick={() => void saveDictionary()}
                >
                  {saving ? '保存中…' : '保存'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {itemEditor ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dictionary-item-editor-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !saving) setItemEditor(null);
          }}
        >
          <div className="modal">
            <div className="modal-head">
              <div>
                <h3 id="dictionary-item-editor-title">
                  {itemEditor.itemId ? '编辑字典项' : '新增字典项'}
                </h3>
                <div className="small muted mt-8">{itemEditor.dictionaryName}</div>
              </div>
              <button
                type="button"
                className="icon-btn"
                disabled={saving}
                onClick={() => setItemEditor(null)}
                aria-label="关闭"
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label htmlFor="dictionary-item-name">名称</label>
                <input
                  id="dictionary-item-name"
                  className="input"
                  type="text"
                  maxLength={24}
                  value={itemEditor.name}
                  onChange={(e) =>
                    setItemEditor({ ...itemEditor, name: e.target.value })
                  }
                  placeholder="例如：词汇搭配"
                />
              </div>
              <div className="field mt-12">
                <label htmlFor="dictionary-item-description">说明</label>
                <input
                  id="dictionary-item-description"
                  className="input"
                  type="text"
                  maxLength={300}
                  value={itemEditor.description}
                  onChange={(e) =>
                    setItemEditor({ ...itemEditor, description: e.target.value })
                  }
                  placeholder="什么时候归入这个细分类…"
                />
              </div>
              {error ? (
                <div className="field-error" role="alert" style={{ marginTop: 10 }}>
                  {error}
                </div>
              ) : null}
              <div className="modal-foot" style={{ padding: '16px 0 0' }}>
                <span style={{ marginRight: 'auto' }} />
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={saving}
                  onClick={() => setItemEditor(null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={saving}
                  onClick={() => void saveItem()}
                >
                  {saving ? '保存中…' : '保存'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
