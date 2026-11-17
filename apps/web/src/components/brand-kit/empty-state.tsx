import { Palette, Plus } from "lucide-react";
import { useLocale } from "../../lib/i18n";

interface EmptyStateProps {
  onCreateKit: () => void;
}

export function EmptyState({ onCreateKit }: EmptyStateProps) {
  const { t } = useLocale();
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="rounded-2xl bg-muted p-4">
        <Palette className="h-8 w-8 text-muted-foreground" />
      </div>
      <div>
        <h2 className="text-base font-semibold text-foreground sm:text-lg">
          {t("还没有品牌套件")}
        </h2>
        <p className="mt-1 max-w-[280px] text-sm text-muted-foreground">
          {t("建一套品牌套件，把配色、字体、Logo 收在一处，生成时随手引用。")}
        </p>
      </div>
      <button
        type="button"
        onClick={onCreateKit}
        className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 sm:min-h-0"
      >
        <Plus className="h-4 w-4" />
        {t("新建品牌套件")}
      </button>
    </div>
  );
}
