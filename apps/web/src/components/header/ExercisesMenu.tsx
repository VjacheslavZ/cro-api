import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDownIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

import { DueWordsMarker } from './DueWordsMarker';
import { EXERCISES_NAV } from './navLinks';

interface ExercisesMenuProps {
  hasDueWords: boolean;
}

export function ExercisesMenu({ hasDueWords }: ExercisesMenuProps) {
  const { t } = useTranslation();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" />}>
        <span className="relative">
          {t(EXERCISES_NAV.titleKey)}
          {hasDueWords && <DueWordsMarker className="-top-0.5 -right-2" />}
        </span>
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      {/* As wide as the longest label needs: on a wrapped label the dot would sit far from the text */}
      <DropdownMenuContent align="start" className="w-auto min-w-(--anchor-width)">
        {EXERCISES_NAV.links.map(({ to, labelKey, showsDueWords }) => (
          <DropdownMenuItem key={to} render={<Link to={to} />}>
            <span className="relative">
              {t(labelKey)}
              {showsDueWords && hasDueWords && <DueWordsMarker className="-top-0.5 -right-2" />}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
