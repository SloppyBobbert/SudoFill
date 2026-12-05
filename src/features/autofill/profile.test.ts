import { describe, expect, it } from 'vitest';

import { getAddressSamplesForState } from './address-data';
import { DEFAULT_AUTOFILL_SETTINGS } from './constants';
import { generateAutofillProfile } from './profile';

function getAge(isoDate: string) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const birthDate = new Date(year, (month ?? 1) - 1, day ?? 1);
  const now = new Date();
  let age = now.getFullYear() - birthDate.getFullYear();
  const monthDelta = now.getMonth() - birthDate.getMonth();

  if (monthDelta < 0 || (monthDelta === 0 && now.getDate() < birthDate.getDate())) {
    age -= 1;
  }

  return age;
}

describe('generateAutofillProfile', () => {
  it('honors selected state and age range', () => {
    const profile = generateAutofillProfile({
      ...DEFAULT_AUTOFILL_SETTINGS,
      state: 'CA',
      ageMin: '24',
      ageMax: '26',
      sex: 'female',
    });

    expect(profile.state).toBe('CA');
    expect(profile.sex).toBe('female');
    expect(getAge(profile.birthDateIso)).toBeGreaterThanOrEqual(24);
    expect(getAge(profile.birthDateIso)).toBeLessThanOrEqual(26);
  });

  it('skips address fields when address generation is disabled', () => {
    const profile = generateAutofillProfile({
      ...DEFAULT_AUTOFILL_SETTINGS,
      generateAddress: false,
    });

    expect(profile.addressLine1).toBe('');
    expect(profile.addressLine2).toBe('');
    expect(profile.city).toBe('');
    expect(profile.state).toBe('');
    expect(profile.stateName).toBe('');
    expect(profile.country).toBe('');
    expect(profile.countryName).toBe('');
    expect(profile.postalCode).toBe('');
  });

  it('defaults generated addresses to California in the United States', () => {
    const profile = generateAutofillProfile(DEFAULT_AUTOFILL_SETTINGS);

    expect(profile.state).toBe('CA');
    expect(profile.stateName).toBe('California');
    expect(profile.country).toBe('US');
    expect(profile.countryName).toBe('United States');
    expect(profile.businessName).toBeTruthy();
  });

  it('only generates a password when password autofill is enabled', () => {
    expect(generateAutofillProfile(DEFAULT_AUTOFILL_SETTINGS).password).toBe('');

    const profile = generateAutofillProfile({
      ...DEFAULT_AUTOFILL_SETTINGS,
      enablePasswordAutofill: true,
    });

    expect(profile.password.length).toBeGreaterThanOrEqual(12);
    expect(profile.password).toMatch(/[A-Z]/);
    expect(profile.password).toMatch(/[a-z]/);
    expect(profile.password).toMatch(/[0-9]/);
    expect(profile.password).toMatch(/[^A-Za-z0-9]/);
  });

  it('uses the selected state when constraining postal codes', () => {
    const profile = generateAutofillProfile({
      ...DEFAULT_AUTOFILL_SETTINGS,
      generateAddress: true,
      state: 'CA',
    });

    expect(profile.state).toBe('CA');
    expect(profile.stateName).toBe('California');
    expect(getAddressSamplesForState('CA')).toContainEqual({
      city: profile.city,
      postalCode: profile.postalCode,
    });
  });

  it('keeps ISO and split DOB fields on the same date basis', () => {
    const profile = generateAutofillProfile(DEFAULT_AUTOFILL_SETTINGS);

    expect(profile.birthDateIso).toBe(
      `${profile.birthYear}-${profile.birthMonth}-${profile.birthDay}`,
    );
  });

  it('captures a stable age at fill from the generated birthdate', () => {
    const profile = generateAutofillProfile(DEFAULT_AUTOFILL_SETTINGS);

    expect(profile.ageAtFill).toBe(getAge(profile.birthDateIso));
  });
});
