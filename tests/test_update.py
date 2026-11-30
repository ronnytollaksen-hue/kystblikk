import json, shutil, subprocess, sys, tempfile, unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
class UpdateDataTest(unittest.TestCase):
    def test_fixture_import_filters_club_and_merges_sources(self):
        with tempfile.TemporaryDirectory() as tmp:
            result=subprocess.run([sys.executable,str(ROOT/'scripts/update_data.py'),'--fixture-dir',str(ROOT/'tests/fixtures'),'--output-dir',tmp],capture_output=True,text=True)
            self.assertEqual(result.returncode,0,result.stderr+result.stdout)
            geo=json.loads((Path(tmp)/'gear.geojson').read_text(encoding='utf-8'))
            status=json.loads((Path(tmp)/'status.json').read_text(encoding='utf-8'))
            self.assertEqual(len(geo['features']),3)
            kinds=[f['properties']['source_kind'] for f in geo['features']]
            self.assertEqual(kinds.count('official_cleanup'),1)
            self.assertEqual(kinds.count('club_report'),2)
            self.assertTrue(all(f['geometry'] for f in geo['features']))
            self.assertEqual(status['sources']['club_reports']['rows_scanned'],3)
            self.assertEqual(status['sources']['club_reports']['count'],2)
            self.assertTrue(all('raw' not in f['properties'] for f in geo['features']))

    def test_failed_source_preserves_previous_data(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as fixtures:
            shutil.copytree(ROOT/'tests/fixtures',fixtures,dirs_exist_ok=True)
            cmd=[sys.executable,str(ROOT/'scripts/update_data.py'),'--fixture-dir',fixtures,'--output-dir',tmp]
            self.assertEqual(subprocess.run(cmd,capture_output=True).returncode,0)
            (Path(fixtures)/'club.csv').unlink()
            self.assertEqual(subprocess.run(cmd,capture_output=True).returncode,0)
            geo=json.loads((Path(tmp)/'gear.geojson').read_text(encoding='utf-8'))
            status=json.loads((Path(tmp)/'status.json').read_text(encoding='utf-8'))
            self.assertEqual(sum(f['properties']['source_kind']=='club_report' for f in geo['features']),2)
            self.assertEqual(status['sources']['club_reports']['status'],'error')
            self.assertEqual(status['sources']['club_reports']['preserved'],2)
if __name__=='__main__': unittest.main()
