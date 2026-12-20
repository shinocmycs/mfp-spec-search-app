"""Read model-level facts from official Japanese catalog listings."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from decimal import Decimal
import json
from pathlib import Path
import re
import unicodedata
from urllib.parse import urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from lxml import html

SOURCES = [
    ('km', 'コニカミノルタ', 'https://www.konicaminolta.jp/business/products/copiers/color/', 'カラー'),
    ('kmb', 'コニカミノルタ', 'https://www.konicaminolta.jp/business/products/copiers/bw/index.html', 'モノクロ'),
    ('canon', 'キヤノン', 'https://canon.jp/biz/product/printer/office-mfp/lineup/color', 'カラー'),
    ('canonb', 'キヤノン', 'https://canon.jp/biz/product/printer/office-mfp/lineup/mono', 'モノクロ'),
    ('ricoh', 'リコー', 'https://www.ricoh.co.jp/products/maker/ricoh/multi-function-printer', None),
    ('fxdata', '富士フイルムBI', 'https://asset-fb.fujifilm.com/files/utility/api/product-search/v1/www/fb/ja/business/keyword-data-128.json', None),
    ('sharp', 'シャープ', 'https://jp.sharp/business/print/', None),
    ('ky', '京セラ', 'https://www.kyoceradocumentsolutions.co.jp/products/color-multifunction/', 'カラー'),
    ('kyb', '京セラ', 'https://www.kyoceradocumentsolutions.co.jp/products/black-and-white-multifunction/', 'モノクロ'),
    ('toshiba', '東芝テック', 'https://www.toshibatec.co.jp/product/mfp-office/mfp/', None),
    ('mura', 'ムラテック', 'https://www.muratec.jp/ce/products/', None),
]
HOSTS = {urlsplit(s[2]).hostname for s in SOURCES} | {'www.fujifilm.com', 'www.sharp.co.jp'}
UPDATABLE = ('colorType', 'maxPaper', 'speedColor', 'speedMono', 'priceYen', 'status')
SERIES = {
    'km': r'bizhub\s*', 'canon':r'imageFORCE\s+|imageRUNNER ADVANCE(?: DX)?\s+',
    'ricoh':r'RICOH (?:IM|MP)\s+', 'fxdata':r'Apeos(?:Port)?\s+',
    'toshiba':r'e-STUDIO\s*',
}


def tidy(value):
    return ' '.join(unicodedata.normalize('NFKC', value or '').split())


def val(element, xp='string(.)'):
    return tidy(element.xpath(xp))


def cls(name):
    return f'contains(concat(" ",normalize-space(@class)," ")," {name} ")'


def number(value):
    m = re.fullmatch(r'(\d{1,3})(?:枚(?:/分)?|\(A4[タ縦ヨ横][テコ]?\))?', value)
    return int(m[1]) if m and 0 < int(m[1]) <= 200 else None


def price(value):
    m = re.fullmatch(r'([\d,]+(?:\.\d+)?)\s*(万)?円(?:\s*\+税)?', value)
    if m:
        n = Decimal(m[1].replace(',', '')) * (10000 if m[2] else 1)
        if 10000 <= n <= 100000000 and n == int(n):
            return int(n)
    return None


def paper(text):
    m = re.search(r'\b(A[34])(?=\W|$)', text, re.ASCII)
    return m[1] if m else None


def color(text):
    if 'モノクロ' in text:
        return 'モノクロ'
    if 'カラー' in text:
        return 'カラー'


def family_names(value, family):
    m = re.match(f'(?:{SERIES[family]})', value, re.I)
    if not m:
        return
    prefix = m[0].strip()
    parts = re.split(r'\s*/\s*', value[m.end():])
    suffix = ''
    if family == 'toshiba' and re.search(r' Plus(?:モデル)?$', parts[-1], re.I):
        parts[-1] = re.sub(r' Plus(?:モデル)?$', '', parts[-1], flags=re.I)
        suffix = ' Plus'
    for p in parts:
        if re.fullmatch(r'[A-Z]{0,3}\d{2,5}[A-Z]{0,5}(?: CE| Pro| Premium| PFS| R)?', p, re.I):
            yield prefix, f'{prefix} {p}{suffix}'


def allowed(url):
    u = urlsplit(url)
    return u.scheme == 'https' and u.hostname in HOSTS and not u.username and not u.password and u.port in (None,443)


class CheckedRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not allowed(newurl):
            raise ValueError('公式ドメイン外への遷移')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch(url):
    if not allowed(url):
        raise ValueError('公式ドメイン外')
    req = Request(url, headers={'User-Agent':'MFPSpecCatalog/1.0', 'Accept':'text/html, application/json'})
    with build_opener(CheckedRedirect()).open(req, timeout=18) as r:
        b = r.read(4 * 1024 * 1024 + 1)
        if len(b) > 4 * 1024 * 1024:
            raise ValueError('応答が大きすぎます')
        return decode(b, r.headers.get_content_charset())


def decode(data, preferred=None):
    for encoding in dict.fromkeys(x for x in (preferred, 'utf-8', 'cp932') if x):
        try:
            return data.decode(encoding)
        except (UnicodeError, LookupError):
            pass
    return data.decode('utf-8', errors='replace')


def parse(src, raw):
    tag, maker, url, typ = src
    rows = []
    def add(model, href, series=None, **facts):
        link = urljoin(url, href)
        if allowed(link) and model and len(model) <= 90:
            rows.append(dict(manufacturer=maker, model=model, series=series, url=link,
                             listing=url, **{k:v for k,v in facts.items() if v is not None}))
    if tag == 'fxdata':
        for x in json.loads(raw)['products']:
            url2 = urljoin('https://www.fujifilm.com', x['url'])
            desc = tidy(x['sublabel'])
            if '/multifunction-printers/' not in url2 or '複合機' not in desc:
                continue
            for s, name in family_names(tidy(x['label']), 'fxdata'):
                add(name, url2, s, colorType=color(desc), maxPaper=paper(desc),
                    status='販売終了' if x['is_discontinued'] is True else '現行' if x['is_discontinued'] is False else None)
        return rows
    d = html.fromstring(raw)
    if tag in ('km', 'kmb'):
        for row in d.xpath('//*[@id="listTable"]//tr[td[1]/a]'):
            td = row.xpath('./td')
            color_page = tag == 'km'
            if len(td) != (11 if color_page else 10):
                continue
            a = td[0].xpath('./a')[0]
            name = re.sub(r'\s*在庫僅少$', '', val(a))
            m = re.fullmatch(r'bizhub\s*([A-Z]?\d{3,4}\s*[iI]?)(\s+Premium)?', name, re.I)
            if not m:
                continue
            add('bizhub '+m[1].replace(' ','')+(m[2] or ''), a.get('href'), 'bizhub',
                colorType=typ, maxPaper=paper(val(td[2])), priceYen=price(val(td[1])),
                speedColor=number(val(td[3])) if color_page else '非該当',
                speedMono=number(val(td[4 if color_page else 3])))
    elif tag in ('canon', 'canonb'):
        for x in d.xpath(f'//section[{cls("mod-box-product__box")}]'):
            a = x.xpath(f'.//a[{cls("product-link")}]')
            if not a or not a[0].get('href'):
                continue
            name = val(x, f'string(.//span[{cls("name")}])')
            text = val(x)
            mixed = '販売終了' in text or '在庫僅少' in text
            sizes = set(re.findall(r'A[34](?=(?:モノクロ|カラー)複合機)', text))
            for s, model in family_names(name, 'canon'):
                # Listing speeds are series-level ranges; never attribute them to individual models.
                add(model, a[0].get('href'), s, colorType=typ,
                    maxPaper=next(iter(sizes)) if len(sizes)==1 else None,
                    status=None if mixed else '現行')
    elif tag == 'ricoh':
        for a in d.xpath('//a[starts-with(@href,"/products/list/ricoh-im-")]'):
            name=val(a)
            for s, model in family_names(name, 'ricoh'):
                if not model.startswith('RICOH IM CW'):
                    add(model, a.get('href'), s, status='現行')
    elif tag == 'sharp':
        for a in d.xpath(f'//*[@id="lineupArea"]//a[.//h4[{cls("luName")}]]'):
            path = a.get('href','')
            name = tidy(''.join(a.xpath(f'.//h4[{cls("luName")}]/text()')))
            if not re.fullmatch(r'(?:BP|MX)-[A-Z0-9]{4,9}', name) or not re.search(r'/newmodel/(?:color|mono|a4)/', path):
                continue
            c = number(val(a, f'string(.//span[{cls("luColor")}])'))
            m = number(val(a, f'string(.//span[{cls("luMono")}])'))
            typ2 = 'カラー' if '/color/' in path or c else 'モノクロ' if '/mono/' in path else None
            p = val(a, f'string(.//div[{cls("luPriceBlock")}])').removeprefix('本体希望小売価格').strip()
            add(name, path, name.split('-')[0], status='現行', colorType=typ2,
                maxPaper='A4' if '/a4/' in path else 'A3', speedColor=c, speedMono=m, priceYen=price(p))
    elif tag in ('ky','kyb'):
        for a in d.xpath(f'//a[{cls("chart-link")} and .//div[{cls("description")}]]'):
            name = val(a, f'string(.//div[{cls("name")}])')
            m = re.fullmatch(r'((?:TASKalfa|ECOSYS)\s+)?([A-Z]*\d{3,5}[A-Z]{0,5}\+?)(?:\s*/\s*([A-Z]*\d{3,5}[A-Z]{0,5} W|A))?', name, re.I)
            if not m:
                continue
            facts = dict(colorType=typ, maxPaper=paper(val(a,f'string(.//div[{cls("size")}])')),
                         speedMono=number(val(a,f'string(.//div[{cls("mono-quantity")}])')),
                         speedColor=number(val(a,f'string(.//div[{cls("color-quantity")}])')) if typ=='カラー' else '非該当',
                         status='現行')
            p=price(val(a,f'string(.//div[{cls("price")}])'))
            if m[3]=='A':
                add((m[1] or '')+m[2]+'/A',a.get('href'),(m[1] or '').strip(),priceYen=p,**facts)
            else:
                add((m[1] or '')+m[2],a.get('href'),(m[1] or '').strip(),priceYen=p,**facts)
                if m[3]:
                    add((m[1] or '')+m[3],a.get('href'),(m[1] or '').strip(),**facts)
    elif tag == 'toshiba':
        for a in d.xpath(f'//main//a[{cls("card__item-title")}]'):
            name=val(a)
            typ2=color(name)
            for s, model in family_names(re.sub(r'^.*?(?=e-STUDIO)','',name), 'toshiba'):
                add(model,a.get('href'),s,colorType=typ2,status='現行')
    elif tag == 'mura':
        for a in d.xpath('//a[@href]'):
            p=a.get('href')
            if not re.search(r'(?:^|/)products/',urljoin(url,p)) or p.lower().endswith('.pdf'):
                continue
            # Require exact model labels, not descriptions or FAX supplies.
            label=val(a) or val(a,'string(.//img/@alt)')
            if re.fullmatch(r'MFX-[A-Z]?\d{4}[A-Z]?',label,re.I):
                add(label,p,'MFX',status='現行')
    return rows


def key(maker, model):
    s=tidy(model).lower()
    if maker=='富士フイルムBI':
        s=re.split(r'\s*\(model-',s)[0]
    if maker=='リコー':
        s=s.removeprefix('ricoh ')
    if maker=='京セラ':
        s=re.sub(r'^(?:taskalfa|ecosys)\s+','',s)
    return maker,re.sub(r'[\s‐‑–—-]+','',s)


def merge(existing, candidates, stamp):
    by_existing={}
    for row in existing:
        by_existing.setdefault(key(row['manufacturer'],row['model']),[]).append(row)
    groups={}
    for row in candidates:
        groups.setdefault(key(row['manufacturer'],row['model']),[]).append(row)
    result=[dict(x) for x in existing]
    index={x['id']:i for i,x in enumerate(result)}
    added=[]; updated=[]; ambiguous=[]
    for k, sources in sorted(groups.items()):
        hits=by_existing.get(k,[])
        primary=sources[0]
        if len(hits)>1:
            ambiguous.append(f'{primary["manufacturer"]} {primary["model"]}')
            continue
        facts={}
        for field in UPDATABLE:
            seen={x[field] for x in sources if field in x}
            if len(seen)==1:
                facts[field]=seen.pop()
        name=primary['model']
        if hits:
            old=hits[0]
            # A lineup listing does not overturn a previously documented sale end.
            if old.get('status')=='販売終了' and facts.get('status')=='現行':
                facts.pop('status')
            changes={f:v for f,v in facts.items() if old.get(f)!=v}
            if not changes:
                continue
            # Listing price is distinct from historical launch price.
            if 'priceYen' in changes:
                changes.update(currentPriceYen=changes['priceYen'],priceAsOf=stamp[:10])
            row=result[index[old['id']]]
            row.update(changes)
            row['catalogUpdate']={'at':stamp,'fields':{f: next(x['listing'] for x in sources if x.get(f)==v)
                                                        for f,v in facts.items() if f in changes}}
            updated.append(f'{primary["manufacturer"]} {name}')
        else:
            # Avoid creating a duplicate for a single catalog label that omits a hardware variant.
            if any(k[0]==j[0] and len(k[1])>=5 and
                   (j[1].startswith(k[1]) or k[1].startswith(j[1])) and
                   (j[1].endswith(('plus','premium')) or k[1].endswith(('plus','premium'))) for j in by_existing):
                ambiguous.append(f'{primary["manufacturer"]} {name}')
                continue
            stub=re.sub(r'[^a-z0-9]+','-',k[1]).strip('-')
            code=next(s[0] for s in SOURCES if s[1]==k[0])
            ident=f'official-{code}-{stub}'
            if not stub or ident in index:
                ambiguous.append(f'{primary["manufacturer"]} {name}')
                continue
            rec=dict(id=ident,manufacturer=primary['manufacturer'],model=name,series=primary.get('series'),
                     sourceURL=primary['url'],sourceNote='メーカー公式製品一覧。詳細未確認の仕様は空欄。',
                     successorIDs=[],completenessPercent=0,verificationStatus='公式製品一覧で確認',
                     catalogUpdate={'at':stamp,'fields':{f: next(x['listing'] for x in sources if x.get(f)==v)
                                                         for f,v in facts.items()}})
            rec.update(facts)
            if 'priceYen' in facts:
                rec.update(currentPriceYen=facts['priceYen'],priceAsOf=stamp[:10])
            index[ident]=len(result)
            result.append(rec)
            added.append(f'{primary["manufacturer"]} {name}')
    return result,added,updated,ambiguous


def sync(root, fixtures=None, apply=False):
    base=root/'copiers.json'
    existing=json.loads(base.read_text())
    if len(existing)<500 or len({r['id'] for r in existing})!=len(existing):
        raise ValueError('既存データの件数またはIDを確認できません')
    stamp=datetime.now(timezone.utc).isoformat(timespec='seconds')
    def read(src):
        try:
            raw=decode((fixtures/src[0]).read_bytes()) if fixtures else fetch(src[2])
            rows=parse(src,raw)
            if not 2 <= len(rows) <= 180:
                return [],f'型番照合できず（{len(rows)}件）'
            return rows,None
        except Exception as exc:
            return [],str(exc).splitlines()[0][:140]
    with ThreadPoolExecutor(max_workers=5) as pool:
        results=list(pool.map(read,SOURCES))
    report={'checkedAt':stamp,'sources':[dict(manufacturer=s[1],url=s[2],count=len(rows),error=err)
                                        for s,(rows,err) in zip(SOURCES,results)]}
    out,added,updated,ambiguous=merge(existing,[r for rows,_ in results for r in rows],stamp)
    report.update(added=added,updated=updated,ambiguous=ambiguous,total=len(out))
    if not any(rows for rows,_ in results) or len(added)>150 or len(updated)>350:
        raise RuntimeError('取得結果を安全に反映できません。既存のデータは変えていません。')
    print(json.dumps(report,ensure_ascii=False,indent=2))
    if apply:
        for name,value in (('copiers.json',out),('catalog-update.json',report)):
            if name=='copiers.json' and not (added or updated):
                continue
            p=root/name
            t=p.with_suffix('.tmp')
            t.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n')
            t.replace(p)


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--apply',action='store_true')
    p.add_argument('--fixtures',type=Path)
    args=p.parse_args()
    if args.apply and args.fixtures:
        p.error('テストデータは本番データに反映できません')
    sync(Path(__file__).resolve().parent,args.fixtures,args.apply)
