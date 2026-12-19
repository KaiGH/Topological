import yaml
import copy
import os.path
from PIL import Image as PILImage,ImageTk
from tkinter import Canvas, Tk, NW, mainloop
 
#Opening the Yaml File to Print out the Contents
def readYaml(filename):
    with open(filename, encoding='utf-8') as fileReader:
        node_coords = yaml.safe_load(fileReader)
        return (node_coords)

def writeYaml(filename, data):
    with open(filename, 'w', encoding='utf-8') as stream:
        yaml.safe_dump(data, stream)

def _make_edge_template(nodeList, map_name=""):
    for entry in nodeList:
        edges = entry.get("node", {}).get("edges") or []
        if edges:
            return copy.deepcopy(edges[0])
    return {"action": "move_base", "edge_id": "", "inflation_radius": 0.0, "map_2d": map_name, "node": "", "recovery_behaviours_config": "", "top_vel": 0.55}

#Name all Nodes
def nodeNames(filename):
   #Recieves file data from read function
    data = readYaml(filename)
    #returns all nodes that exist in file
    return [node["meta"]["node"] for node in data]

def nodeCoords(filename):
   #Recieves file data from read function
    data = readYaml(filename)
    #returns all nodes that exist in file
    return [[node["node"]["pose"]["position"]["x"],node["node"]["pose"]["position"]["y"], node["meta"]["node"]]for node in data]

#Generates all Numbers Attached to Waypoints, Finds the Next Unused Number
def nodeNumber(filename):
    data = readYaml(filename)
    #searches all "WayPoint" data and takes the numbers from the ends of those strings
    numbers = [int(node["meta"]["node"][8:]) for node in data if node["meta"]["node"].startswith("WayPoint") and node["meta"]["node"][8:].isdigit()]
    #puts numbers in order
    numbers.sort()
    #returns the next number in sequence
    return numbers[-1] + 1 if numbers else 1

#Editing Existing Node Data in the Yaml File
def editNode(filename):
    nodeList = readYaml(filename)
    print(nodeNames(filename))
    print("Choose a node to edit")
    nodeName = input("Enter node: \n")
    while True:
        try:
            newX = float(input("enter new x value: \n"))
            newY = float(input("enter new y value: \n"))
            break
        except ValueError:
            print("Please enter numeric values to edit a node!")
    
    #Searches from the First to the Last Node
    for index in range(len(nodeList)):     
    #If the Node Matches with the Inputted Node
      if nodeList[index]["meta"]["node"] == nodeName:
          #Changing Variables to Match User Input
          nodeList[index]["node"]["pose"]["position"]["x"] = newX
          nodeList[index]["node"]["pose"]["position"]["y"] = newY
          print(nodeList[index]["node"]["pose"]["position"])
          
          #Writes New Yaml Data into File
          writeYaml(filename, nodeList)
          break
#Deleting Nodes
def deleteNode(filename):
    nodeList = readYaml(filename)
    print("Choose a node to delete")
    nodeName = input("Enter node: \n")
    #Deletes Node and any edges pointing to it
    newList = [node for node in nodeList if node["meta"]["node"] != nodeName]
    if len(newList) != len(nodeList):
        for node in newList:
            edges = node["node"].get("edges") or []
            node["node"]["edges"] = [edge for edge in edges if edge.get("node") != nodeName]
        writeYaml(filename, newList)


#Adding Path Data in the Yaml File
def addPath(filename):
    nodeList = readYaml(filename)
    nodeName1 = input("Enter start WayPoint: \n")
    nodeName2 = input("Enter end WayPoint: \n")
    names = {node["meta"]["node"] for node in nodeList}
    if nodeName1 not in names or nodeName2 not in names:
        return
    newPath = _make_edge_template(nodeList)
    newPath["edge_id"] = nodeName1 + "_" + nodeName2
    newPath["node"] = nodeName2

    for index in range(len(nodeList)):
        if nodeName1 == nodeList[index]["meta"]["node"]:
            nodeList[index]["node"].setdefault("edges", []).append(newPath)
            writeYaml(filename, nodeList)
            break
            #how to access a specific path print(nodeList[1]["node"]["edges"][0]["edge_id"])

#Deleting Existing Node
def deletePath(filename):
     nodeList = readYaml(filename)
     print("Select nodes to remove path")
     nodeName1 = input("Enter start node of path: \n")
     nodeName2 = input("Enter end node of path: \n")
     searchPath = nodeName1 + "_" + nodeName2      
     removed = False
     for i in range(len(nodeList)):
        edges = nodeList[i]["node"].get("edges") or []
        filtered = [edge for edge in edges if edge.get("edge_id") != searchPath]
        if len(filtered) != len(edges):
            removed = True
            nodeList[i]["node"]["edges"] = filtered
     if removed:
        writeYaml(filename, nodeList)


def pathNums(filename):
    nodeList = readYaml(filename)
    paths = []
    for i in range(len(nodeList)):     
        source = nodeList[i]["meta"]["node"]
        for edge in nodeList[i]["node"].get("edges") or []:
            dest = edge.get("node")
            if dest:
                paths.append([[source], [dest]])
    return paths

def printPaths(filename):
    nodeList = readYaml(filename)
    for i in range(len(nodeList)):     
       print("For node", nodeList[i]["meta"]["node"], "these paths exist:")
       for j in range(len(nodeList[i]["node"]["edges"])):
           print(nodeList[i]["node"]["edges"][j]["edge_id"])

#Adding a New Node to The Yaml File
def addNode(filename):
    #Get User Input
    print("to make new node, enter x and y")
    while True:
        try:
            newX = float(input("enter new x value: \n"))
            newY = float(input("enter new y value: \n"))
            break
        except ValueError:
            print("Please enter numeric values to add a new node!")

    #Gets File, Takes a Node to be Used as a Template for our New Node
    nodeList = readYaml(filename)
    if not nodeList:
        return
    newNode = copy.deepcopy(nodeList[0])
    #Calls next number in sequence of nodes to define this new one
    newNumber = nodeNumber(filename)
    
    #More attributes can be changed but I've started with node definition, name, x and y
    newNode["meta"]["node"] = "WayPoint"+str(newNumber)
    newNode["node"]["name"] = "WayPoint"+str(newNumber)
    newNode["node"]["pose"]["position"]["x"] = newX
    newNode["node"]["pose"]["position"]["y"] = newY
    newNode["node"]["edges"] = []
    #For testing the new node and the old one are different in the way you want
    print("\nNew Node:\n")
    print(newNode)   
    print("\nNode 1 for Comparison:\n")
    print(nodeList[0]) 
    
    #Appends new node to rest of the file then dumps into file
    nodeList.append(newNode)
    writeYaml(filename, nodeList)

def showMap(filename, imagename, ORIGIN, SCALE, scale):
    points = nodeCoords(filename)
    im = PILImage.open(imagename)
    width, height = im.size
    root = Tk()      
    canvas = Canvas(root, width=width/SCALE, height = height/SCALE)
    canvas.pack()      
    image2=im.resize((max(1,int(width/SCALE)),max(1,int(height/SCALE))),PILImage.Resampling.LANCZOS)
    riseholme2=ImageTk.PhotoImage(image2)
    canvas.image = riseholme2
    canvas.create_image(0,0, anchor=NW, image=riseholme2) 

    paths = pathNums(filename)

    for path in paths: 
        pointA = path[0][0]
        pointB = path[1][0]
    
        pointACoords = None
        pointBCoords = None

        for point in points:
            if point[2] == pointA:
                pointACoords = [point[0], point[1]]
            if point[2] == pointB:
                pointBCoords = [point[0], point[1]]
        if(pointACoords != None and pointBCoords != None):
                draw_line(pointACoords, pointBCoords, scale, ORIGIN, SCALE, width, height, canvas)

    for point in points:
        draw_point(point[0], point[1], scale, point[2].removeprefix("WayPoint"), ORIGIN, SCALE, width, height, canvas)

    mainloop()  

def draw_point(x, y, scale, label, ORIGIN, SCALE, width, height, canvas):
    newX, newY =  (((x-ORIGIN[0])/scale)/SCALE), (height/SCALE)- (((y-ORIGIN[1])/scale)/SCALE)
    radius = 7.5
    canvas.create_oval(newX - radius, newY - radius, newX + radius, newY + radius, fill = 'blue')
    canvas.create_text(newX, newY, text = label, font=("Courier", 6), fill='white')

def draw_line(a, b, scale, ORIGIN, SCALE, width, height, canvas):
    newAX, newAY =  (((a[0]-ORIGIN[0])/scale)/SCALE), (height/SCALE)- (((a[1]-ORIGIN[1])/scale)/SCALE)
    newBX, newBY =  (((b[0]-ORIGIN[0])/scale)/SCALE), (height/SCALE)- (((b[1]-ORIGIN[1])/scale)/SCALE)
    canvas.create_line(newAX, newAY, newBX, newBY)
  
def switch(TMAP, YAML, PGM):
        yamlFile = readYaml(YAML)
        SCALE = 1.5
        scale = float(yamlFile["resolution"])
        ORIGIN = (yamlFile["origin"][0], yamlFile["origin"][1])
        i=0
        while True:
            try:
                while i != 9:
                    print("Enter the number corrosponding to the function you wish to execute:")
                    print("1.Add Node\n2.Edit Node\n3.Delete Node\n4.Print Nodes\n5.Add Path\n6.Delete Path\n7.Print Paths\n8.Show Map\n9.Close Program")
                    i = int(input("-> "))
                    if i == 1:
                        addNode(TMAP)  
                    if i == 2:
                        editNode(TMAP)  
                    if i == 3:
                        deleteNode(TMAP)
                    if i == 4:
                        print(nodeNames(TMAP)) 
                    if i == 5:
                        addPath(TMAP)  
                    if i == 6:
                        deletePath(TMAP)
                    if i == 7:
                        printPaths(TMAP)
                    if i == 8:
                        showMap(TMAP, PGM, ORIGIN, SCALE, scale)
                break
            except ValueError:
                print("Please make sure you enter a number between 1 and 9! \n")

def cli_input():
    #Exception handling interations
    while True:
        TMAP = str(input("Please input the TMAP file path you will be using: "))
        #User input for files being used
        if os.path.exists(TMAP) != True:
            print("Please enter a valid file or make sure your files are in the correct folder")
            continue
        break
    while True:
        YAML = str(input("Please input the YAML file path you will be using: "))
        if os.path.exists(YAML) != True:
            print("Please enter a valid file or make sure your files are in the correct folder")
            continue
        break
    while True:
        PGM = str(input("Please input the PGM file path you will be using: "))
        if os.path.exists(PGM) != True: #Checking the file exists and is in the correct place
            print("Please enter a valid file or make sure your files are in the correct folder")
            continue
            #Iterates unitl a correct file is inputted
        break
    switch(TMAP,YAML,PGM)

if __name__ == "__main__":
    cli_input()
#Initial function

#Uncomment the function you wish to call
#All methods take file name to make file switching easy

#readYaml("riseholme.tmap")
#addNode("riseholme.tmap")
#addPath("riseholme.tmap")
#nodeNames("riseholme.tmap")
#editYaml("riseholme.tmap")
#deletePath("riseholme.tmap")
#print(nodeNumber("riseholme.tmap"))
#deleteNode("riseholme.tmap")
