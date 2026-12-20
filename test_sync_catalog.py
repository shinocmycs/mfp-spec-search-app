import unittest
from sync_catalog import SOURCES, allowed, key, merge, parse, number, price

def sample(name='bizhub C251i', **fields):
    return dict(manufacturer='コニカミノルタ',model=name, series='bizhub',
                url=SOURCES[0][2],listing=SOURCES[0][2],**fields)

class CatalogTest(unittest.TestCase):
    def test_exact_fields(self):
        self.assertEqual(price('160.5万円'), 1605000)
        self.assertEqual(price('1,320,000円+税'), 1320000)
        self.assertIsNone(price('1,320,000円~'))
        self.assertIsNone(number('25～45'))
        self.assertFalse(allowed('https://www.sharp.co.jp.example.org/'))
        self.assertFalse(allowed('https://x@www.sharp.co.jp/'))
    def test_merge_keeps_unverified_fields_and_previous_ids(self):
        base=[dict(sample(),id='k1',fax='オプション',successorIDs=['k2'],priceYen=1400000),
              dict(sample('bizhub C203'),id='k2',status='販売終了')]
        results,added,updated,_=merge(base,[sample('bizhub C251 i',priceYen=1605000,speedMono=25),
                                         sample('bizhub C301i',speedMono=30)],'2026-12-20T00:00:00+00:00')
        self.assertEqual([r['id'] for r in results[:2]],['k1','k2'])
        self.assertEqual(results[1],base[1])
        self.assertEqual(results[0]['fax'],'オプション')
        self.assertEqual(results[0]['successorIDs'],['k2'])
        self.assertEqual(results[0]['currentPriceYen'],1605000)
        self.assertNotIn('launchPriceYen',results[0])
        self.assertEqual(len(added),1)
        self.assertEqual(len(updated),1)
        self.assertEqual(merge(results,[sample('bizhub C251 i',priceYen=1605000,speedMono=25),
                                        sample('bizhub C301i',speedMono=30)],'later')[1:3],([],[]))
    def test_ambiguous_and_conflicts(self):
        base=[dict(sample(),id='1',status='販売終了',speedMono=25)]
        candidates=[sample(status='現行',speedMono=21),sample(speedMono=31)]
        self.assertEqual(merge(base,candidates,'now')[0],base)
        disputed=base+[dict(sample('bizhub C251 i'),id='2')]
        self.assertEqual(merge(disputed,candidates,'now')[0],disputed)
        self.assertEqual(len(merge(disputed,candidates,'now')[3]),1)
    def test_canon_does_not_apply_range(self):
        canon=SOURCES[2]
        fixture='<section class="mod-box-product__box"><span class="name">imageFORCE C5170F／C5140F</span><a class="product-link" href="/product">A3カラー複合機</a>40～70枚／分</section>'
        x=parse(canon,fixture)
        self.assertEqual([r["model"] for r in x],['imageFORCE C5170F','imageFORCE C5140F'])
        self.assertEqual(x[0]["maxPaper"],'A3')
        self.assertNotIn('speedColor',x[0])
    def test_variants_remain_distinct(self):
        self.assertNotEqual(key('東芝テック','e-STUDIO 3525AC Plus'),key('東芝テック','e-STUDIO 3525AC'))
        self.assertNotEqual(key('キヤノン','imageFORCE C3130F'),key('キヤノン','imageFORCE C3130FQ'))
        self.assertEqual(key('富士フイルムBI','Apeos C5571 (Model-PFS)'),key('富士フイルムBI','Apeos C5571'))

if __name__=='__main__':
    unittest.main()
