package com.jaaukya.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*

@Composable
fun TripShelf(trips:List<Trip>,open:(Trip)->Unit,create:()->Unit){
    var query by rememberSaveable{mutableStateOf("")}
    var searching by rememberSaveable{mutableStateOf(false)}
    val shown=trips.filter{listOf(it.title,it.origin,it.destination,it.dates).any{v->v.contains(query,true)}}
    Column(Modifier.widthIn(max=640.dp).fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement=Arrangement.spacedBy(16.dp)){
        Row(verticalAlignment=Alignment.CenterVertically){
            Icon(Icons.Rounded.Backpack,null,Modifier.size(27.dp),tint=Blue)
            Text(" Jaau Kya?",Modifier.weight(1f),fontWeight=FontWeight.Bold,color=Blue,fontSize=20.sp)
            IconButton(onClick={searching=!searching;query=""},Modifier.background(Color.White,CircleShape)){
                Icon(if(searching)Icons.Rounded.Close else Icons.Rounded.Search,"Search trips")}
        }
        if(searching) OutlinedTextField(query,{query=it},Modifier.fillMaxWidth(),singleLine=true,
            label={Text("Find a trip")},shape=RoundedCornerShape(18.dp))
        Row(verticalAlignment=Alignment.CenterVertically){
            Text("My trips",Modifier.weight(1f),fontSize=32.sp,lineHeight=39.sp,fontWeight=FontWeight.Bold, letterSpacing=(-1).sp)
            Button(onClick=create,contentPadding=PaddingValues(horizontal=15.dp),modifier=Modifier.heightIn(min=46.dp)){
                Icon(Icons.Rounded.Add,null,Modifier.size(20.dp));Text(" New trip",fontWeight=FontWeight.Bold)}
        }
        if(shown.isEmpty()) Panel{Text(if(trips.isEmpty())"Where to first?" else "No matching trips",fontWeight=FontWeight.Bold)}
        shown.firstOrNull()?.let{t->
            Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(30.dp)).background(Color.White).clickable{open(t)}){
                Box{
                    Image(painterResource(art(t.art)),null,Modifier.fillMaxWidth().aspectRatio(1.85f),contentScale=ContentScale.Crop)
                    Row(Modifier.padding(14.dp).background(Color.White.copy(alpha=.96f),CircleShape).padding(horizontal=12.dp,vertical=7.dp),verticalAlignment=Alignment.CenterVertically){
                        Icon(Icons.Rounded.CalendarToday,null,Modifier.size(14.dp),tint=Blue)
                        Text("  "+t.dates.ifBlank{"Dates open"},fontWeight=FontWeight.SemiBold,fontSize=13.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                    }
                }
                Row(Modifier.padding(19.dp),verticalAlignment=Alignment.CenterVertically){
                    Column(Modifier.weight(1f)){
                        Text(t.title,fontSize=26.sp,lineHeight=32.sp,fontWeight=FontWeight.Bold,maxLines=1,overflow=TextOverflow.Ellipsis)
                        Spacer(Modifier.height(7.dp))
                        Faces(t)
                    }
                    Box(Modifier.size(48.dp).background(Color(0xffffdfc5),CircleShape),contentAlignment=Alignment.Center){
                        Icon(Icons.Rounded.ArrowOutward,null,tint=Orange)
                    }
                }
            }
        }
        if(shown.size>1)Text("More getaways",fontSize=20.sp,fontWeight=FontWeight.Bold)
        shown.drop(1).chunked(2).forEach{pair->
            Row(horizontalArrangement=Arrangement.spacedBy(14.dp)){
                pair.forEach{t->
                    Column(Modifier.weight(1f).clip(RoundedCornerShape(24.dp)).background(Color.White).clickable{open(t)}){
                        Image(painterResource(art(t.art)),null,Modifier.fillMaxWidth().aspectRatio(1.2f),contentScale=ContentScale.Crop)
                        Column(Modifier.padding(14.dp)){
                            Text(t.title,fontWeight=FontWeight.Bold,fontSize=18.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                            Text(t.dates.ifBlank{"Dates open"},color=Muted,style=MaterialTheme.typography.bodySmall)
                        }
                    }
                }
                if(pair.size==1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun Faces(t:Trip){
    Row(verticalAlignment=Alignment.CenterVertically){
        Row(horizontalArrangement=Arrangement.spacedBy((-5).dp)){
            t.people.take(4).forEachIndexed{i,m->
                Box(Modifier.size(29.dp).background(listOf(Color(0xffbddbff),Color(0xffffd5b7),Color(0xffb2ebd5),Color(0xffdccfff))[i],CircleShape)
                    .border(2.dp,Color.White,CircleShape),contentAlignment=Alignment.Center){
                    Text(m.name.take(1).uppercase(),style=MaterialTheme.typography.labelSmall,fontWeight=FontWeight.Bold)
                }
            }
        }
        Text("  "+t.people.size+if(t.people.size==1)" traveler" else " travelers",color=Muted,style=MaterialTheme.typography.bodySmall)
    }
}

@Composable
fun Board(t:Trip,update:(Trip)->Unit,go:(Int)->Unit){
    var group by remember{mutableStateOf(false)}
    Box(Modifier.clip(RoundedCornerShape(26.dp))){
        Image(painterResource(art(t.art)),null,Modifier.fillMaxWidth().aspectRatio(1.95f),contentScale=ContentScale.Crop)
        Text(t.dates.ifBlank{"Dates open"},Modifier.align(Alignment.BottomStart).padding(14.dp).background(Color.White,CircleShape).padding(horizontal=14.dp,vertical=7.dp),style=MaterialTheme.typography.labelLarge)
    }
    if(t.reason.isNotBlank())Text(t.reason,color=Muted)
    Panel(onClick={group=true}){
        Row(verticalAlignment=Alignment.CenterVertically){
            Column(Modifier.weight(1f)){
                Text("Who's coming?",fontWeight=FontWeight.Bold,fontSize=18.sp)
                Spacer(Modifier.height(8.dp));Faces(t)
            }
            Icon(Icons.Rounded.GroupAdd,"Manage travelers",tint=Blue)
        }
    }
    Row(horizontalArrangement=Arrangement.spacedBy(12.dp)){
        listOf("Plan & costs","Checklist").forEachIndexed{i,s->
            Column(Modifier.weight(1f).clip(RoundedCornerShape(22.dp)).background(if(i==0)Color(0xffe0eaff) else Color(0xffffebd9))
                .clickable{go(i+1)}.padding(16.dp)){
                Icon(if(i==0)Icons.Rounded.Wallet else Icons.Rounded.FactCheck,null,tint=if(i==0)Blue else Orange)
                Spacer(Modifier.height(12.dp))
                Text(s,fontWeight=FontWeight.Bold)
                Text(if(i==1)"${t.open.size} open" else if(t.cost.shares.isEmpty()||t.plan.prices.isEmpty())"Add costs" else
                    money(t.cost.shares.first())+(if(t.cost.missing.isEmpty())" each" else " + extras"),style=MaterialTheme.typography.bodySmall)
            }
        }
    }
    Button(onClick={go(3)},Modifier.fillMaxWidth().heightIn(min=54.dp)){
        Icon(Icons.Rounded.Favorite,null,Modifier.size(19.dp));Text("  Show my family",fontWeight=FontWeight.Bold)
    }
    if(t.open.isNotEmpty())Panel(onClick={go(2)}){
        Text("Still to check",fontWeight=FontWeight.Bold)
        t.open.take(3).forEach{Text("•  "+it.question,Modifier.padding(top=8.dp),color=Muted)}
    }
    if(group)GroupEditor(t,{group=false}){update(it);group=false}
}

@Composable
private fun GroupEditor(t:Trip,close:()->Unit,save:(Trip)->Unit){
    var people by remember{mutableStateOf(t.members)}
    var name by remember{mutableStateOf("")}
    var error by remember{mutableStateOf("")}
    fun append():Boolean{
        val v=name.trim()
        if(v.isEmpty()||people.any{it.name.equals(v,true)}){error="Choose a new name";return false}
        people=people+Member(v);name="";error="";return true
    }
    Editor("Travelers",close,{
        if(name.isBlank()||append()){
            if(people.none{it.going})error="Select at least one traveler"
            else save(t.copy(members=people))
        }
    }){
        people.forEachIndexed{i,m->
            Row(verticalAlignment=Alignment.CenterVertically){
                Text(m.name,Modifier.weight(1f),fontWeight=FontWeight.Bold)
                Text(if(m.going)"Going" else "Out")
                Switch(m.going,{v->people=people.toMutableList().apply{set(i,m.copy(going=v))}})
                IconButton(onClick={people=people.filterIndexed{j,_->j!=i}}){Icon(Icons.Rounded.Close,"Remove "+m.name)}
            }
            if(m.going)Row(verticalAlignment=Alignment.CenterVertically){
                Checkbox(m.consent,{v->people=people.toMutableList().apply{set(i,m.copy(consent=v))}})
                Text("Agreed to share name",style=MaterialTheme.typography.bodySmall)
            }
        }
        OutlinedTextField(name,{name=it},label={Text("Friend’s name")},singleLine=true,
            trailingIcon={IconButton(onClick={append()}){Icon(Icons.Rounded.Add,"Add friend")}})
        if(error.isNotEmpty())Text(error,color=Orange)
    }
}
