/**
 * Registration phone rules (MA-DEC-016): a required number with an international
 * country code, validated per country and normalized to E.164 using the
 * maintained Google libphonenumber metadata (libphonenumber-js, full set).
 * Uniqueness and verification are server rules for B-01; the browser never decides them.
 */
import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
} from 'libphonenumber-js/max';

export type { CountryCode };

export type Country = {
  iso: CountryCode;
  name: string;
  dialCode: string;
  flag: string;
};

export const defaultCountry: CountryCode = 'AM';

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

// Regional indicator symbols render as the flag emoji on most systems.
function flagOf(iso: string) {
  return String.fromCodePoint(...[...iso].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
}

/** Every country and territory in the metadata, sorted by English name. */
export const countries: readonly Country[] = getCountries()
  .map((iso) => ({
    iso,
    name: regionNames.of(iso) ?? iso,
    dialCode: `+${getCountryCallingCode(iso)}`,
    flag: flagOf(iso),
  }))
  .sort((a, b) => a.name.localeCompare(b.name, 'en'));

const byIso = new Map(countries.map((country) => [country.iso, country]));

export function countryOf(iso: string): Country | undefined {
  return byIso.get(iso as CountryCode);
}

/** Matches a search by country name, ISO code or dialing code ("+374", "374", "arm"). */
export function searchCountries(query: string): readonly Country[] {
  const term = query.trim().toLowerCase();
  if (!term) return countries;
  const digits = term.replace(/^\+/, '');
  if (/^\d+$/.test(digits)) {
    return countries.filter((country) => country.dialCode.slice(1).startsWith(digits));
  }
  // Exact ISO code first ("am" → Armenia), then names that start with the term, then the rest.
  const rank = (country: Country) => {
    const name = country.name.toLowerCase();
    if (country.iso.toLowerCase() === term) return 0;
    if (name.startsWith(term)) return 1;
    return name.includes(term) ? 2 : 3;
  };
  return countries
    .map((country) => ({ country, rank: rank(country) }))
    .filter((entry) => entry.rank < 3)
    .sort((a, b) => a.rank - b.rank)
    .map((entry) => entry.country);
}

const allowedCharacters = /^\+?[\d\s().-]+$/;

function parse(iso: CountryCode, input: string) {
  const value = input.trim();
  if (!value || !allowedCharacters.test(value)) return undefined;
  // A number typed with "+" carries its own country code; otherwise the selected country
  // supplies it, and the metadata removes that country's national prefix (e.g. 0 in Armenia).
  return value.startsWith('+')
    ? parsePhoneNumberFromString(value)
    : parsePhoneNumberFromString(value, iso);
}

/** The number in E.164 form, or null when it is not a valid number. */
export function toE164(iso: CountryCode, input: string): string | null {
  const parsed = parse(iso, input);
  return parsed?.isValid() ? parsed.number : null;
}

/**
 * For a valid number: the country it belongs to and its national format. The country can
 * differ from the selection when the number was typed with "+" or when several countries
 * share a dialing code (+1, +7, +44 …).
 */
export function resolvePhone(
  iso: CountryCode,
  input: string,
): { country: CountryCode; national: string; e164: string } | undefined {
  const parsed = parse(iso, input);
  if (!parsed?.isValid()) return undefined;
  return { country: parsed.country ?? iso, national: parsed.formatNational(), e164: parsed.number };
}

export function phoneError(iso: string, input: string): string | undefined {
  const value = input.trim();
  if (!value) return 'Enter your phone number.';
  if (!allowedCharacters.test(value)) return 'Use digits only.';
  const country = countryOf(iso);
  if (!country) return 'Select a country.';
  return toE164(country.iso, value)
    ? undefined
    : `Enter a valid phone number for ${country.name} (${country.dialCode}).`;
}
