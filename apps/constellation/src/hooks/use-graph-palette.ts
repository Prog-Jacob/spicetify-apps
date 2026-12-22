import { useThemeValue } from '@shared/hooks';
import { samePalette, readGraphPalette, type GraphPalette } from '../map/theme';

export const useGraphPalette = (): GraphPalette => useThemeValue(readGraphPalette, samePalette);
