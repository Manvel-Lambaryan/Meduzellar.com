import {
  countries,
  countryOf,
  defaultCountry,
  phoneError,
  resolvePhone,
  searchCountries,
  toE164,
} from './phone';

describe('registration phone (MA-DEC-016)', () => {
  it('lists every country and territory with flag, name and dialing code', () => {
    expect(countries.length).toBeGreaterThan(240);
    expect(countryOf(defaultCountry)).toEqual({
      iso: 'AM',
      name: 'Armenia',
      dialCode: '+374',
      flag: '🇦🇲',
    });
    expect(countryOf('GG')?.dialCode).toBe('+44');
  });

  it('normalizes to E.164 and drops the Armenian national 0', () => {
    expect(toE164('AM', '091 23-45-67')).toBe('+37491234567');
    expect(toE164('AM', '91234567')).toBe('+37491234567');
    expect(toE164('US', '(201) 555-0123')).toBe('+12015550123');
  });

  it('keeps the leading 0 where it is part of the number', () => {
    expect(toE164('IT', '06 6982 1234')).toBe('+390669821234');
  });

  it('validates per country', () => {
    expect(toE164('AM', '123')).toBeNull();
    expect(toE164('AM', '0123456789012345')).toBeNull();
    expect(phoneError('AM', '91234567')).toBeUndefined();
    expect(phoneError('US', '055 123 4567')).toBe(
      'Enter a valid phone number for United States (+1).',
    );
  });

  it('resolves the real country when a dialing code is shared', () => {
    expect(resolvePhone('US', '(416) 555-0123')).toMatchObject({
      country: 'CA',
      e164: '+14165550123',
    });
    expect(resolvePhone('RU', '701 234 5678')?.country).toBe('KZ');
  });

  it('accepts a number typed with its own country code', () => {
    expect(phoneError('AM', '+49 30 901820')).toBeUndefined();
    expect(resolvePhone('AM', '+49 30 901820')).toMatchObject({
      country: 'DE',
      e164: '+4930901820',
    });
  });

  it('reports missing numbers, letters and unknown countries', () => {
    expect(phoneError('AM', '   ')).toBe('Enter your phone number.');
    expect(phoneError('AM', '91a234567')).toBe('Use digits only.');
    expect(phoneError('ZZ', '91234567')).toBe('Select a country.');
  });

  it('searches by name, ISO code and dialing code', () => {
    expect(searchCountries('arm')[0]?.iso).toBe('AM');
    expect(searchCountries('am')[0]?.iso).toBe('AM');
    expect(searchCountries('+374').map((country) => country.iso)).toEqual(['AM']);
    const plusOne = searchCountries('1').map((country) => country.iso);
    expect(plusOne).toEqual(expect.arrayContaining(['US', 'CA', 'JM']));
    expect(searchCountries('united').map((country) => country.iso)).toEqual(
      expect.arrayContaining(['AE', 'GB', 'US']),
    );
    expect(searchCountries('zzzz')).toEqual([]);
  });
});
