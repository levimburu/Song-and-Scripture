import kjv from './data/kjv.json'
import neno from './data/neno.json'
import web from './data/web.json'
import { registerBible } from './bible'

registerBible(kjv)
registerBible(web)
registerBible(neno)
