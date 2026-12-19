import { expect, it } from 'vitest';
import { understand } from '../src/voice';

const types = [{ id: 's', name: 'School' }, { id: 'p', name: 'Personal' }];
const hear = (t: string) => understand(t, types, [{ id: 'x', name: 'Water the plants' }]);
const names = (t: string) => hear(t).map((x) => x.name);

it('splits a spoken list into tasks', () => {
  expect(names('I need to email my professor, finish the lab report and then call mom')).toEqual(['Email my professor', 'Finish the lab report', 'Call mom']);
  expect(names('buy milk and eggs and clean my room')).toEqual(['Buy milk and eggs', 'Clean my room']);
  expect(names('can you add a task to read chapter 3.2 please')).toEqual(['Read chapter 3.2']);
});
it('picks up the type', () => {
  expect(hear('lab report for school, personal: call mom')).toMatchObject([{ name: 'Lab report', type: 's' }, { name: 'Call mom', type: 'p' }]);
  expect(hear('look for schools')).toMatchObject([{ name: 'Look for schools', type: null }]);
});
it('recognises a task already in the pile', () => {
  expect(hear('water the plants')[0].existing).toBe('x');
  expect(hear(', and ,')).toEqual([]);
});
