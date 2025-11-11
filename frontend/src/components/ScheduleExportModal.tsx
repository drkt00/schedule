import { FormEvent, useEffect, useMemo, useState } from "react";
import type { AcademicGroup, WeekVariant } from "../types";
import { WEEK_VARIANTS, WEEK_VARIANT_LABEL } from "../types";

interface ScheduleExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  groups: AcademicGroup[];
  isExporting: boolean;
  errorMessage?: string | null;
  defaultSelectedGroupId?: string | null;
  onExport: (payload: { groupIds: string[]; weekVariants: WeekVariant[] }) => void | Promise<void>;
  progress?: { state: "idle" | "in-progress" | "done"; message: string } | null;
}

const normalize = (value: string) => value.trim().toLowerCase();

const ScheduleExportModal = ({
  isOpen,
  onClose,
  groups,
  isExporting,
  errorMessage,
  defaultSelectedGroupId,
  onExport,
  progress
}: ScheduleExportModalProps) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [selectedVariants, setSelectedVariants] = useState<WeekVariant[]>([...WEEK_VARIANTS]);
  const [localError, setLocalError] = useState<string | null>(null);

  const progressVariant = useMemo(() => {
    if (!progress) {
      return "";
    }
    if (progress.state === "in-progress") {
      return "schedule-export-progress--active";
    }
    if (progress.state === "done") {
      return errorMessage ? "schedule-export-progress--error" : "schedule-export-progress--done";
    }
    return "schedule-export-progress--idle";
  }, [progress, errorMessage]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setSearchTerm("");
    setLocalError(null);
    setSelectedVariants((prev) => (prev.length > 0 ? prev : [...WEEK_VARIANTS]));
    setSelectedGroupIds((prev) => {
      if (prev.length > 0) {
        return prev;
      }
      if (defaultSelectedGroupId) {
        return [defaultSelectedGroupId];
      }
      return prev;
    });
  }, [isOpen, defaultSelectedGroupId]);

  useEffect(() => {
    if (!isOpen) {
      setSelectedGroupIds([]);
      setSelectedVariants([...WEEK_VARIANTS]);
    }
  }, [isOpen]);

  const filteredGroups = useMemo(() => {
    const normalizedSearch = normalize(searchTerm);
    if (!normalizedSearch) {
      return groups;
    }
    return groups.filter((group) => {
      const code = normalize(group.code);
      const name = normalize(group.displayName);
      return code.includes(normalizedSearch) || name.includes(normalizedSearch);
    });
  }, [groups, searchTerm]);

  const toggleGroup = (groupId: string) => {
    setSelectedGroupIds((prev) => {
      if (prev.includes(groupId)) {
        return prev.filter((id) => id !== groupId);
      }
      return [...prev, groupId];
    });
  };

  const toggleVariant = (variant: WeekVariant) => {
    setSelectedVariants((prev) => {
      if (prev.includes(variant)) {
        return prev.filter((item) => item !== variant);
      }
      return [...prev, variant];
    });
  };

  const handleSelectAllGroups = () => {
    setSelectedGroupIds(groups.map((group) => group.code));
  };

  const handleClearGroups = () => {
    setSelectedGroupIds([]);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const uniqueGroupIds = Array.from(new Set(selectedGroupIds));
    if (uniqueGroupIds.length === 0) {
      setLocalError("Оберіть щонайменше одну групу.");
      return;
    }
    if (selectedVariants.length === 0) {
      setLocalError("Оберіть тижні для експорту.");
      return;
    }
    setLocalError(null);
    onExport({ groupIds: uniqueGroupIds, weekVariants: selectedVariants });
  };

  if (!isOpen) {
    return null;
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal schedule-export-modal">
        <div className="modal-header">
          <h2>Експорт розкладу в PDF</h2>
          <button
            type="button"
            className="btn btn--ghost modal-header__close"
            onClick={onClose}
            disabled={isExporting}
            aria-label="Закрити"
          >
            ✕
          </button>
        </div>
        <form className="modal-form" onSubmit={handleSubmit}>
          <label>
            Пошук групи
            <input
              type="text"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Введіть код або назву групи"
            />
          </label>

          <div className="schedule-export-helpers">
            <span>Обрано: {selectedGroupIds.length}</span>
            <div className="schedule-export-helpers__actions">
              <button type="button" className="btn btn--ghost" onClick={handleSelectAllGroups}>
                Обрати всі
              </button>
              <button type="button" className="btn btn--ghost" onClick={handleClearGroups}>
                Очистити
              </button>
            </div>
          </div>

          <div className="schedule-export-group-list" role="listbox" aria-multiselectable="true">
            {filteredGroups.map((group) => {
              const checked = selectedGroupIds.includes(group.code);
              return (
                <button
                  type="button"
                  key={group.code}
                  className={`schedule-export-group-item${checked ? " is-selected" : ""}`}
                  onClick={() => toggleGroup(group.code)}
                  aria-pressed={checked}
                >
                  <span className="schedule-export-group-code">{group.code}</span>
                  <span className="schedule-export-group-name">{group.displayName}</span>
                </button>
              );
            })}
            {filteredGroups.length === 0 && (
              <p className="schedule-export-empty">Груп не знайдено.</p>
            )}
          </div>

          <fieldset className="schedule-export-week-options">
            <legend>Тижні</legend>
            {WEEK_VARIANTS.map((variant) => (
              <label key={variant} className="checkbox-field">
                <input
                  type="checkbox"
                  checked={selectedVariants.includes(variant)}
                  onChange={() => toggleVariant(variant)}
                />
                <span>{WEEK_VARIANT_LABEL[variant]}</span>
              </label>
            ))}
          </fieldset>

          {(localError || errorMessage) && (
            <p className="form-error">{localError ?? errorMessage}</p>
          )}

          {progress && (
            <div
              className={`schedule-export-progress ${progressVariant}`.trim()}
              role="status"
              aria-live="polite"
            >
              {progress.state === "in-progress" && (
                <span className="schedule-export-progress__spinner" aria-hidden="true" />
              )}
              <span>{progress.message}</span>
            </div>
          )}

          <div className="modal-actions">
            <div className="action-buttons">
              <button type="button" className="btn btn--ghost" onClick={onClose} disabled={isExporting}>
                Скасувати
              </button>
              <button type="submit" className="btn btn--primary" disabled={isExporting}>
                {isExporting ? "Формуємо…" : "Створити PDF"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ScheduleExportModal;
