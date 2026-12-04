---
navTitle: FlowFuse Tables
meta:
   description: Create a FlowFuse Tables database for an Enterprise team, build tables with the wizard, and query it from Node-RED or any Postgres client.
---

# FlowFuse Tables

::warning
This feature is currently in [the beta state](https://flowfuse.com/handbook/engineering/releases/#beta-release).
::

From FlowFuse v2.20.0 Teams (Enterprise teams only) can create a relational database to use to store data.

You can create a database by selecting the Tables entry in the left hand menu

![Screenshot of FF Tables create database menu](./images/tables/create-database.png){data-zoomable}
_Screenshot of FF Tables create database menu_

Once you have created a database you can use the wizard to create some tables. The wizard offers a subset of the most used column types and has the option to set default values and generate sequences for ids. Tick Primary key on the column that identifies each row. A table can have one primary key column, it cannot allow null, and picking an auto-increment type does not make a column the primary key by itself.

![Screenshot of create tables wizard](./images/tables/create-table-wizard.png){data-zoomable}
_Screenshot of create tables wizard_

Once the tables have data in them the rows will be displayed in the Explorer tab, 25 at a time. On a longer table, use the controls under the grid to move between pages or change how many rows are shown per page. Click a column's name to sort the whole table by that column, click again to turn the order around, and a third time to go back to the table's own order. A table with more than 10,000 rows shows its first 10,000, and its row count as 10000+. A table that big can only be sorted by its primary key.

![Screenshot of Tables Explorer](./images/tables/tables-ui-screenshot.png){data-zoomable}
_Screenshot of Tables Explorer_

## Query Nodes

FlowFuse Node-RED instances come with a Query Node that will be enabled if running in a Team with a FlowFuse Tables database enabled. This node will automatically import the required credentials to connect to the database.

![Screenshot of Node-RED query node](./images/tables/tables-query-node.png){data-zoomable}
_Screenshot of Node-RED query node_

## Postgres Clients

You can connect any Postgres Client to the FlowFuse Tables database using the information on the Credentials tab

![Screenshot of credentials](./images/tables/credentials.png){data-zoomable}
_Screenshot of credentials_
