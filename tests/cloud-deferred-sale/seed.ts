import { writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
if (process.env.CLOUD_DEFER_LOCAL_TEST !== '1' || process.env.DATABASE_URL !== 'postgresql://jason@127.0.0.1:55479/cross_device_defer_test') throw new Error('DISPOSABLE_LOOPBACK_REQUIRED')
async function main() {
const { prisma } = await import('../../lib/prisma')
const { signSession } = await import('../../lib/session')
const tenant=await prisma.tenant.create({data:{name:'Browser isolated DEFER'}})
const store=await prisma.store.create({data:{tenantId:tenant.id,name:'LOCAL DEFER FIXTURE',code:'LOCAL-'+randomUUID(),checkoutMode:'DEFERRED_PAYMENT',businessType:'RETAIL'}})
const owner=await prisma.user.create({data:{tenantId:tenant.id,username:randomUUID(),displayName:'Local Owner',role:'OWNER'}})
await prisma.userStoreRole.create({data:{tenantId:tenant.id,storeId:store.id,userId:owner.id,role:'OWNER'}})
await prisma.product.create({data:{tenantId:tenant.id,barcode:'8992696529816',name:'LOCAL NESCAFE',sellPrice:0.75,mainUnitName:'罐',auxEnabled:true,auxBarcode:'08992696529823',auxUnitName:'箱',auxConversionFactor:30,auxSellPrice:15}})
await prisma.v3PrintControlPlane.create({data:{tenantId:tenant.id,storeId:store.id,mode:'V3_ACTIVE'}})
const cookie=signSession({tenantId:tenant.id,storeId:store.id,userId:owner.id,role:'OWNER'})
writeFileSync('/private/tmp/es-cross-device-browser-fixture.json',JSON.stringify({tenantId:tenant.id,storeId:store.id,storeCode:store.code,userId:owner.id,cookie}))
await prisma.$disconnect(); console.log('Disposable local browser fixture created')
}
void main()
