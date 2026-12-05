import { faker } from '@faker-js/faker';

export type StateAddressSample = {
  city: string;
  postalCode: string;
};

const STATE_ADDRESS_SAMPLES: Record<string, ReadonlyArray<StateAddressSample>> = {
  AL: [
    { city: 'Birmingham', postalCode: '35203' },
    { city: 'Huntsville', postalCode: '35801' },
    { city: 'Mobile', postalCode: '36602' },
  ],
  AK: [
    { city: 'Anchorage', postalCode: '99501' },
    { city: 'Fairbanks', postalCode: '99701' },
    { city: 'Juneau', postalCode: '99801' },
  ],
  AZ: [
    { city: 'Phoenix', postalCode: '85004' },
    { city: 'Tucson', postalCode: '85701' },
    { city: 'Scottsdale', postalCode: '85251' },
  ],
  AR: [
    { city: 'Little Rock', postalCode: '72201' },
    { city: 'Fayetteville', postalCode: '72701' },
    { city: 'Fort Smith', postalCode: '72901' },
  ],
  CA: [
    { city: 'Los Angeles', postalCode: '90012' },
    { city: 'San Francisco', postalCode: '94103' },
    { city: 'San Diego', postalCode: '92101' },
  ],
  CO: [
    { city: 'Denver', postalCode: '80202' },
    { city: 'Boulder', postalCode: '80302' },
    { city: 'Colorado Springs', postalCode: '80903' },
  ],
  CT: [
    { city: 'Hartford', postalCode: '06103' },
    { city: 'New Haven', postalCode: '06510' },
    { city: 'Stamford', postalCode: '06901' },
  ],
  DE: [
    { city: 'Wilmington', postalCode: '19801' },
    { city: 'Dover', postalCode: '19901' },
    { city: 'Newark', postalCode: '19711' },
  ],
  FL: [
    { city: 'Miami', postalCode: '33130' },
    { city: 'Orlando', postalCode: '32801' },
    { city: 'Tampa', postalCode: '33602' },
  ],
  GA: [
    { city: 'Atlanta', postalCode: '30303' },
    { city: 'Savannah', postalCode: '31401' },
    { city: 'Athens', postalCode: '30601' },
  ],
  HI: [
    { city: 'Honolulu', postalCode: '96813' },
    { city: 'Hilo', postalCode: '96720' },
    { city: 'Kailua', postalCode: '96734' },
  ],
  ID: [
    { city: 'Boise', postalCode: '83702' },
    { city: 'Idaho Falls', postalCode: '83402' },
    { city: 'Coeur d Alene', postalCode: '83814' },
  ],
  IL: [
    { city: 'Chicago', postalCode: '60602' },
    { city: 'Springfield', postalCode: '62701' },
    { city: 'Evanston', postalCode: '60201' },
  ],
  IN: [
    { city: 'Indianapolis', postalCode: '46204' },
    { city: 'Fort Wayne', postalCode: '46802' },
    { city: 'Bloomington', postalCode: '47401' },
  ],
  IA: [
    { city: 'Des Moines', postalCode: '50309' },
    { city: 'Cedar Rapids', postalCode: '52401' },
    { city: 'Iowa City', postalCode: '52240' },
  ],
  KS: [
    { city: 'Wichita', postalCode: '67202' },
    { city: 'Topeka', postalCode: '66603' },
    { city: 'Overland Park', postalCode: '66212' },
  ],
  KY: [
    { city: 'Louisville', postalCode: '40202' },
    { city: 'Lexington', postalCode: '40507' },
    { city: 'Covington', postalCode: '41011' },
  ],
  LA: [
    { city: 'New Orleans', postalCode: '70112' },
    { city: 'Baton Rouge', postalCode: '70801' },
    { city: 'Lafayette', postalCode: '70501' },
  ],
  ME: [
    { city: 'Portland', postalCode: '04101' },
    { city: 'Bangor', postalCode: '04401' },
    { city: 'Augusta', postalCode: '04330' },
  ],
  MD: [
    { city: 'Baltimore', postalCode: '21202' },
    { city: 'Annapolis', postalCode: '21401' },
    { city: 'Bethesda', postalCode: '20814' },
  ],
  MA: [
    { city: 'Boston', postalCode: '02108' },
    { city: 'Cambridge', postalCode: '02139' },
    { city: 'Worcester', postalCode: '01608' },
  ],
  MI: [
    { city: 'Detroit', postalCode: '48226' },
    { city: 'Ann Arbor', postalCode: '48104' },
    { city: 'Grand Rapids', postalCode: '49503' },
  ],
  MN: [
    { city: 'Minneapolis', postalCode: '55401' },
    { city: 'Saint Paul', postalCode: '55101' },
    { city: 'Duluth', postalCode: '55802' },
  ],
  MS: [
    { city: 'Jackson', postalCode: '39201' },
    { city: 'Biloxi', postalCode: '39530' },
    { city: 'Oxford', postalCode: '38655' },
  ],
  MO: [
    { city: 'Kansas City', postalCode: '64106' },
    { city: 'Saint Louis', postalCode: '63101' },
    { city: 'Columbia', postalCode: '65201' },
  ],
  MT: [
    { city: 'Billings', postalCode: '59101' },
    { city: 'Missoula', postalCode: '59801' },
    { city: 'Bozeman', postalCode: '59715' },
  ],
  NE: [
    { city: 'Omaha', postalCode: '68102' },
    { city: 'Lincoln', postalCode: '68508' },
    { city: 'Kearney', postalCode: '68847' },
  ],
  NV: [
    { city: 'Las Vegas', postalCode: '89101' },
    { city: 'Reno', postalCode: '89501' },
    { city: 'Henderson', postalCode: '89015' },
  ],
  NH: [
    { city: 'Manchester', postalCode: '03101' },
    { city: 'Concord', postalCode: '03301' },
    { city: 'Portsmouth', postalCode: '03801' },
  ],
  NJ: [
    { city: 'Newark', postalCode: '07102' },
    { city: 'Jersey City', postalCode: '07302' },
    { city: 'Princeton', postalCode: '08540' },
  ],
  NM: [
    { city: 'Albuquerque', postalCode: '87102' },
    { city: 'Santa Fe', postalCode: '87501' },
    { city: 'Las Cruces', postalCode: '88001' },
  ],
  NY: [
    { city: 'New York', postalCode: '10007' },
    { city: 'Brooklyn', postalCode: '11201' },
    { city: 'Buffalo', postalCode: '14202' },
  ],
  NC: [
    { city: 'Charlotte', postalCode: '28202' },
    { city: 'Raleigh', postalCode: '27601' },
    { city: 'Durham', postalCode: '27701' },
  ],
  ND: [
    { city: 'Fargo', postalCode: '58102' },
    { city: 'Bismarck', postalCode: '58501' },
    { city: 'Grand Forks', postalCode: '58201' },
  ],
  OH: [
    { city: 'Columbus', postalCode: '43215' },
    { city: 'Cleveland', postalCode: '44114' },
    { city: 'Cincinnati', postalCode: '45202' },
  ],
  OK: [
    { city: 'Oklahoma City', postalCode: '73102' },
    { city: 'Tulsa', postalCode: '74103' },
    { city: 'Norman', postalCode: '73069' },
  ],
  OR: [
    { city: 'Portland', postalCode: '97204' },
    { city: 'Eugene', postalCode: '97401' },
    { city: 'Salem', postalCode: '97301' },
  ],
  PA: [
    { city: 'Philadelphia', postalCode: '19107' },
    { city: 'Pittsburgh', postalCode: '15222' },
    { city: 'Harrisburg', postalCode: '17101' },
  ],
  RI: [
    { city: 'Providence', postalCode: '02903' },
    { city: 'Newport', postalCode: '02840' },
    { city: 'Warwick', postalCode: '02886' },
  ],
  SC: [
    { city: 'Charleston', postalCode: '29401' },
    { city: 'Columbia', postalCode: '29201' },
    { city: 'Greenville', postalCode: '29601' },
  ],
  SD: [
    { city: 'Sioux Falls', postalCode: '57104' },
    { city: 'Rapid City', postalCode: '57701' },
    { city: 'Pierre', postalCode: '57501' },
  ],
  TN: [
    { city: 'Nashville', postalCode: '37219' },
    { city: 'Memphis', postalCode: '38103' },
    { city: 'Knoxville', postalCode: '37902' },
  ],
  TX: [
    { city: 'Austin', postalCode: '78701' },
    { city: 'Dallas', postalCode: '75201' },
    { city: 'Houston', postalCode: '77002' },
  ],
  UT: [
    { city: 'Salt Lake City', postalCode: '84111' },
    { city: 'Provo', postalCode: '84601' },
    { city: 'Park City', postalCode: '84060' },
  ],
  VT: [
    { city: 'Burlington', postalCode: '05401' },
    { city: 'Montpelier', postalCode: '05602' },
    { city: 'Brattleboro', postalCode: '05301' },
  ],
  VA: [
    { city: 'Richmond', postalCode: '23219' },
    { city: 'Arlington', postalCode: '22201' },
    { city: 'Charlottesville', postalCode: '22902' },
  ],
  WA: [
    { city: 'Seattle', postalCode: '98104' },
    { city: 'Spokane', postalCode: '99201' },
    { city: 'Tacoma', postalCode: '98402' },
  ],
  WV: [
    { city: 'Charleston', postalCode: '25301' },
    { city: 'Morgantown', postalCode: '26505' },
    { city: 'Huntington', postalCode: '25701' },
  ],
  WI: [
    { city: 'Milwaukee', postalCode: '53202' },
    { city: 'Madison', postalCode: '53703' },
    { city: 'Green Bay', postalCode: '54301' },
  ],
  WY: [
    { city: 'Cheyenne', postalCode: '82001' },
    { city: 'Jackson', postalCode: '83001' },
    { city: 'Laramie', postalCode: '82070' },
  ],
};

export function getAddressSamplesForState(state: string): ReadonlyArray<StateAddressSample> {
  return STATE_ADDRESS_SAMPLES[state] ?? [];
}

export function getAddressSampleForState(state: string): StateAddressSample | null {
  const samples = getAddressSamplesForState(state);

  if (!samples.length) {
    return null;
  }

  return faker.helpers.arrayElement([...samples]);
}
